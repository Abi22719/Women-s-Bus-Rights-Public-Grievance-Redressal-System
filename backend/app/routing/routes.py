"""Government Department Routing, official grievance channels, report download, and external confirmation APIs."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from flask import Blueprint, Response, request
from app.common.audit import record_audit_log
from app.common.decorators import _extract_request_actor
from app.common.responses import success_response
from app.database import execute_write, query_one, run_in_transaction
from app.errors import AuthorizationError, NotFoundError, ValidationError
from app.notifications.service import notify_department_forwarded
from app.routing.rules import (
    DEPARTMENT_CATALOG,
    EXTERNAL_CHANNELS,
    OFFICIAL_HELPLINES,
    format_complaint_report_text,
    resolve_department_routing,
)
from app.routing.service import (
    get_routing_for_complaint,
    sync_complaint_to_mongo,
    upsert_complaint_routing,
    verify_receipt_confirm_token,
)

routing_bp = Blueprint("routing", __name__, url_prefix="/api/v1")

ALLOWED_EXTERNAL_CHANNELS = set(EXTERNAL_CHANNELS.keys()) | {"manual_depot"}


def _now_utc_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _iso_utc(val) -> str | None:
    if val is None:
        return None
    if hasattr(val, "isoformat"):
        text = val.isoformat()
        return f"{text}Z" if getattr(val, "tzinfo", None) is None else text
    return str(val)


@routing_bp.get("/routing/departments")
def list_departments_and_channels():
    """Return all configured Tamil Nadu transport grievance authorities and official channels."""
    return success_response(
        data={
            "departments": DEPARTMENT_CATALOG,
            "official_channels": list(EXTERNAL_CHANNELS.values()),
            "official_helplines": OFFICIAL_HELPLINES,
            "external_integration_available": False,
        },
        message="Government transport department catalog retrieved.",
    )


@routing_bp.post("/routing/resolve")
def resolve_authority_preview():
    """Preview the responsible transport authority from bus operator, route, district, and location."""
    body = request.get_json(silent=True) or {}
    resolved = resolve_department_routing(
        bus_operator=body.get("bus_operator"),
        route_number=body.get("route_number"),
        district=body.get("district"),
        town_area=body.get("town_area"),
        boarding_stop=body.get("boarding_stop"),
        category=body.get("category"),
    )
    return success_response(data=resolved, message="Responsible transport authority identified.")


@routing_bp.get("/complaints/<tracking_code>/report")
def download_complaint_report(tracking_code: str):
    """Download an official grievance dossier (.txt or .json) for external portal submission or records."""
    code = tracking_code.strip().upper()
    row = query_one(
        "SELECT c.*, u.full_name AS assigned_officer_name, u.depot_code AS assigned_officer_depot "
        "FROM complaints c LEFT JOIN users u ON u.id = c.assigned_officer_id "
        "WHERE c.tracking_code = %s LIMIT 1",
        (code,),
    )
    if not row:
        raise NotFoundError(f"No complaint found for tracking code '{tracking_code}'.")

    actor = _extract_request_actor()
    receipt_token = request.args.get("receipt_token", "").strip()
    is_authorized = (
        (
            actor is not None
            and (
                actor["role"] in {"admin", "officer"}
                or (row.get("reporter_user_id") is not None and int(row["reporter_user_id"]) == int(actor["user_id"]))
            )
        )
        or verify_receipt_confirm_token(code, receipt_token)
    )

    routing_data = get_routing_for_complaint(int(row["id"]), complaint_row=row)
    is_anonymous = bool(row.get("is_anonymous"))
    officer_status = (
        f"Assigned ({row.get('assigned_officer_name') or 'Officer'})"
        if row.get("assigned_officer_id")
        else "Awaiting officer assignment"
    )

    report_payload = {
        "tracking_code": row["tracking_code"],
        "status": row.get("status"),
        "priority": row.get("priority"),
        "category": row.get("category"),
        "route_number": row.get("route_number"),
        "bus_registration": row.get("bus_registration") if is_authorized else None,
        "district": row.get("district"),
        "town_area": row.get("town_area") if is_authorized else None,
        "boarding_stop": row.get("boarding_stop") if is_authorized else None,
        "incident_time": _iso_utc(row.get("incident_time")),
        "created_at": _iso_utc(row.get("created_at")),
        "reporter_name": "Anonymous" if (is_anonymous or not is_authorized) else row.get("reporter_name"),
        "is_anonymous": is_anonymous,
        "description": row.get("description") if is_authorized else None,
        "officer_assignment_status": officer_status,
        "investigation_findings": row.get("investigation_findings") if is_authorized else None,
        "action_taken_summary": row.get("action_taken_summary"),
        "closure_reason": row.get("closure_reason"),
        "department_routing": routing_data,
        "access_scope": "authorized_full" if is_authorized else "public_limited",
    }

    fmt = (request.args.get("format") or "txt").strip().lower()
    if fmt == "json":
        return Response(
            json.dumps(report_payload, indent=2, ensure_ascii=False),
            status=200,
            mimetype="application/json",
            headers={"Content-Disposition": f'attachment; filename="complaint-{code}.json"'},
        )

    txt = format_complaint_report_text(report_payload)
    return Response(
        txt,
        status=200,
        mimetype="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="complaint-{code}.txt"'},
    )


@routing_bp.post("/complaints/<tracking_code>/external-confirmation")
def confirm_external_submission(tracking_code: str):
    """Explicitly record whether external submission on CM Helpline / TNSTC / RTO has been confirmed."""
    code = tracking_code.strip().upper()
    body = request.get_json(silent=True) or {}

    row = query_one(
        "SELECT id, tracking_code, reporter_user_id, assigned_officer_id, route_number, district, town_area, boarding_stop, category, status "
        "FROM complaints WHERE tracking_code = %s LIMIT 1",
        (code,),
    )
    if not row:
        raise NotFoundError(f"No complaint found for tracking code '{tracking_code}'.")

    actor = _extract_request_actor()
    receipt_token = (body.get("receipt_token") or request.headers.get("X-Receipt-Token") or "").strip()
    authorized_actor = actor is not None and (
        actor["role"] in {"admin", "officer"}
        or (row.get("reporter_user_id") is not None and int(row["reporter_user_id"]) == int(actor["user_id"]))
    )
    if not authorized_actor and not verify_receipt_confirm_token(code, receipt_token):
        raise AuthorizationError("Authentication or valid submission receipt token is required to confirm external submission.")

    confirmed = bool(body.get("confirmed", True))
    channel = (body.get("external_channel") or "tn_cm_helpline").strip().lower()
    if channel not in ALLOWED_EXTERNAL_CHANNELS:
        raise ValidationError("Invalid external grievance channel.", details={"field": "external_channel"})

    ext_ref = (body.get("external_reference_number") or "").strip()[:80] or None
    ext_notes = (body.get("external_notes") or "").strip()[:500] or None
    if confirmed and not ext_ref:
        raise ValidationError(
            "Please enter the external grievance reference number received from the official portal.",
            details={"field": "external_reference_number"},
        )

    now_str = _now_utc_str()
    actor_id = int(actor["user_id"]) if actor else row.get("reporter_user_id")
    confirmed_val = 1 if confirmed else 0
    confirmed_at_val = now_str if confirmed else None

    def _tx(cursor):
        upsert_complaint_routing(
            cursor,
            complaint_id=int(row["id"]),
            tracking_code=code,
            route_number=row.get("route_number"),
            district=row.get("district"),
            town_area=row.get("town_area"),
            boarding_stop=row.get("boarding_stop"),
            category=row.get("category"),
        )
        cursor.execute(
            "UPDATE complaint_department_routing "
            "SET external_submission_confirmed = %s, external_channel = %s, external_reference_number = %s, "
            "external_notes = %s, external_confirmed_at = %s, external_confirmed_by = %s, updated_at = %s "
            "WHERE complaint_id = %s",
            (confirmed_val, channel, ext_ref, ext_notes, confirmed_at_val, actor_id, now_str, int(row["id"])),
        )
        remark_text = (
            f"External submission confirmed on {channel} (Ref: {ext_ref})."
            if confirmed
            else f"External submission marked unconfirmed ({channel})."
        )
        cursor.execute(
            "INSERT INTO complaint_updates (complaint_id, actor_user_id, previous_status, new_status, entry_kind, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (int(row["id"]), actor_id, row["status"], row["status"], "external_confirmation", remark_text, 0, now_str),
        )
        if actor_id:
            record_audit_log(
                cursor,
                actor_id,
                "EXTERNAL_GRIEVANCE_CONFIRM",
                "complaint",
                code,
                remark_text,
                {"confirmed": confirmed, "channel": channel, "external_reference_number": ext_ref},
            )
        if confirmed:
            routing_info = resolve_department_routing(
                route_number=row.get("route_number"),
                district=row.get("district"),
                town_area=row.get("town_area"),
                boarding_stop=row.get("boarding_stop"),
                category=row.get("category"),
            )
            notify_department_forwarded(
                cursor,
                complaint_id=int(row["id"]),
                tracking_code=code,
                reporter_user_id=row.get("reporter_user_id"),
                department_name=f"{routing_info['department_name']} ({channel})",
                external_ref=ext_ref,
            )

    run_in_transaction(_tx)
    sync_complaint_to_mongo(int(row["id"]))
    updated = get_routing_for_complaint(int(row["id"]), complaint_row=row)
    return success_response(data={"tracking_code": code, "department_routing": updated}, message="External submission status recorded.")
