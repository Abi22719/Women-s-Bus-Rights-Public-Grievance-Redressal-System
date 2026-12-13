"""Transport Officer case-management, investigation, evidence review, and audit APIs."""

from datetime import datetime, timezone
import csv
import io
from flask import Blueprint, Response, g, request
from app.admin.routes import _format_officer_identifier, _iso_utc, _record_audit
from app.ai.service import get_ai_classification_for_complaint
from app.common.decorators import require_roles
from app.notifications.service import (
    notify_complaint_escalated,
    notify_department_forwarded,
    notify_status_change,
)
from app.common.responses import success_response
from app.database import execute_write, query_all, query_one, run_in_transaction
from app.errors import AuthorizationError, NotFoundError, ValidationError
from app.routing.rules import get_department_by_code, resolve_department_routing
from app.routing.service import (
    get_routing_for_complaint,
    sync_complaint_to_mongo,
    upsert_complaint_routing,
)

officer_bp = Blueprint("officer", __name__, url_prefix="/api/v1/officer")

OFFICER_ALLOWED_STATUSES = {
    "received",
    "under_review",
    "assigned",
    "investigation",
    "action_taken",
    "resolved",
    "closed",
    "rejected",
    "urgent",
}
COMPLETED_STATUSES = {"resolved", "closed", "rejected"}
PRE_INVESTIGATION_STATUSES = {"submitted", "received", "under_review", "assigned"}


def _now_utc_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _serialize_incident_time(value) -> str | None:
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def _get_authorized_complaint_or_403(tracking_code: str) -> dict:
    code = tracking_code.strip().upper()
    row = query_one(
        "SELECT c.id, c.tracking_code, c.reporter_user_id, c.assigned_officer_id, c.reporter_name, "
        "c.reporter_phone, c.reporter_email, c.bus_registration, c.route_number, c.district, c.town_area, "
        "c.boarding_stop, c.latitude, c.longitude, c.location_source, c.incident_time, c.category, "
        "c.priority, c.status, c.language_code, c.description, c.is_anonymous, c.assigned_at, "
        "c.officer_accepted_at, c.investigation_findings, c.action_taken_summary, c.info_requested_at, "
        "c.info_request_note, c.closure_reason, c.created_at, c.updated_at, "
        "u.full_name AS assigned_officer_name, u.depot_code AS assigned_officer_depot "
        "FROM complaints c "
        "LEFT JOIN users u ON u.id = c.assigned_officer_id "
        "WHERE c.tracking_code = %s LIMIT 1",
        (code,),
    )
    if not row:
        raise NotFoundError(f"No complaint found for tracking code '{tracking_code}'.")

    actor = g.current_actor
    if actor["role"] == "officer":
        assigned_id = row.get("assigned_officer_id")
        if assigned_id is None or int(assigned_id) != int(actor["user_id"]):
            raise AuthorizationError(
                "You can only access complaints explicitly assigned to you."
            )
    return row


def _serialize_complaint_row(row: dict) -> dict:
    assigned_id = row.get("assigned_officer_id")
    return {
        "id": int(row["id"]),
        "tracking_code": row["tracking_code"],
        "reporter_name": "Anonymous" if row.get("is_anonymous") else row.get("reporter_name"),
        "reporter_phone": None if row.get("is_anonymous") else row.get("reporter_phone"),
        "reporter_email": None if row.get("is_anonymous") else row.get("reporter_email"),
        "bus_registration": row.get("bus_registration"),
        "route_number": row.get("route_number"),
        "district": row.get("district"),
        "town_area": row.get("town_area"),
        "boarding_stop": row.get("boarding_stop"),
        "latitude": float(row["latitude"]) if row.get("latitude") is not None else None,
        "longitude": float(row["longitude"]) if row.get("longitude") is not None else None,
        "location_source": row.get("location_source"),
        "incident_time": _serialize_incident_time(row.get("incident_time")),
        "category": row.get("category"),
        "priority": row.get("priority"),
        "status": row.get("status"),
        "language_code": row.get("language_code"),
        "description": row.get("description"),
        "is_anonymous": bool(row.get("is_anonymous")),
        "assigned_officer_id": int(assigned_id) if assigned_id is not None else None,
        "assigned_officer_name": row.get("assigned_officer_name"),
        "assigned_officer_depot": row.get("assigned_officer_depot"),
        "assigned_at": _iso_utc(row.get("assigned_at")),
        "officer_accepted_at": _iso_utc(row.get("officer_accepted_at")),
        "investigation_findings": row.get("investigation_findings"),
        "action_taken_summary": row.get("action_taken_summary"),
        "info_requested_at": _iso_utc(row.get("info_requested_at")),
        "info_request_note": row.get("info_request_note"),
        "closure_reason": row.get("closure_reason"),
        "created_at": _iso_utc(row.get("created_at")),
        "updated_at": _iso_utc(row.get("updated_at")),
        "evidence_count": int(row.get("evidence_count") or 0),
        "notes_count": int(row.get("notes_count") or 0),
        "department_routing": get_routing_for_complaint(int(row["id"]), complaint_row=row),
    }


def _compute_metrics(rows: list[dict]) -> dict:
    return {
        "assigned_complaints": len(rows),
        "new_assignments": sum(
            1 for r in rows if r.get("status") == "assigned" and not r.get("officer_accepted_at")
        ),
        "investigation_count": sum(1 for r in rows if r.get("status") == "investigation"),
        "action_taken_count": sum(1 for r in rows if r.get("status") == "action_taken"),
        "resolved_count": sum(1 for r in rows if r.get("status") in {"resolved", "closed"}),
        "pending_count": sum(1 for r in rows if r.get("status") not in COMPLETED_STATUSES),
    }


@officer_bp.get("/queue")
@require_roles("officer", "admin")
def get_officer_queue():
    actor = g.current_actor
    status_filter = request.args.get("status", "").strip()
    category_filter = request.args.get("category", "").strip()
    search_q = request.args.get("q", "").strip().lower()
    scope = request.args.get("scope", "all").strip().lower()

    if actor["role"] == "officer":
        all_rows = query_all(
            "SELECT c.*, "
            "(SELECT COUNT(*) FROM complaint_evidence ce WHERE ce.complaint_id = c.id) AS evidence_count, "
            "(SELECT COUNT(*) FROM complaint_updates cu WHERE cu.complaint_id = c.id) AS notes_count, "
            "u.full_name AS assigned_officer_name, u.depot_code AS assigned_officer_depot "
            "FROM complaints c "
            "LEFT JOIN users u ON u.id = c.assigned_officer_id "
            "WHERE c.assigned_officer_id = %s "
            "ORDER BY c.updated_at DESC, c.id DESC",
            (actor["user_id"],),
        )
    else:
        all_rows = query_all(
            "SELECT c.*, "
            "(SELECT COUNT(*) FROM complaint_evidence ce WHERE ce.complaint_id = c.id) AS evidence_count, "
            "(SELECT COUNT(*) FROM complaint_updates cu WHERE cu.complaint_id = c.id) AS notes_count, "
            "u.full_name AS assigned_officer_name, u.depot_code AS assigned_officer_depot "
            "FROM complaints c "
            "LEFT JOIN users u ON u.id = c.assigned_officer_id "
            "ORDER BY c.updated_at DESC, c.id DESC"
        )

    metrics = _compute_metrics(all_rows)
    serialized_all = [_serialize_complaint_row(r) for r in all_rows]

    filtered = serialized_all
    if scope == "active":
        filtered = [r for r in filtered if r.get("status") not in COMPLETED_STATUSES]
    elif scope == "completed":
        filtered = [r for r in filtered if r.get("status") in COMPLETED_STATUSES]

    if status_filter:
        filtered = [r for r in filtered if r.get("status") == status_filter]
    if category_filter:
        filtered = [r for r in filtered if r.get("category") == category_filter]
    if search_q:
        filtered = [
            r
            for r in filtered
            if search_q in (r.get("tracking_code") or "").lower()
            or search_q in (r.get("route_number") or "").lower()
            or search_q in (r.get("district") or "").lower()
            or search_q in (r.get("boarding_stop") or "").lower()
        ]

    completed_cases = [r for r in serialized_all if r.get("status") in COMPLETED_STATUSES]
    officer_user = query_one(
        "SELECT id, full_name, email, phone, depot_code, preferred_language, role "
        "FROM users WHERE id = %s LIMIT 1",
        (actor["user_id"],),
    )

    return success_response(
        data={
            "queue": filtered,
            "completed_cases": completed_cases,
            "metrics": metrics,
            "officer": {
                "id": int(actor["user_id"]),
                "officer_identifier": _format_officer_identifier(
                    officer_user or {"id": actor["user_id"], "depot_code": ""}
                ),
                "full_name": (officer_user or {}).get("full_name"),
                "depot_code": (officer_user or {}).get("depot_code"),
                "role": actor["role"],
            },
            "filters": {
                "status": status_filter,
                "category": category_filter,
                "q": search_q,
                "scope": scope,
            },
        },
        message="Assigned complaint queue retrieved.",
    )


@officer_bp.get("/complaints/<tracking_code>")
@require_roles("officer", "admin")
def get_officer_complaint_detail(tracking_code: str):
    row = _get_authorized_complaint_or_403(tracking_code)
    evidence_rows = query_all(
        "SELECT id, file_name, file_type, media_kind, file_size_bytes, uploaded_at "
        "FROM complaint_evidence WHERE complaint_id = %s ORDER BY uploaded_at ASC, id ASC",
        (row["id"],),
    )
    timeline_rows = query_all(
        "SELECT cu.id, cu.previous_status, cu.new_status, cu.entry_kind, cu.remarks, cu.is_internal, cu.created_at, "
        "u.full_name AS actor_name, u.role AS actor_role, u.depot_code AS actor_depot "
        "FROM complaint_updates cu "
        "LEFT JOIN users u ON u.id = cu.actor_user_id "
        "WHERE cu.complaint_id = %s ORDER BY cu.created_at ASC, cu.id ASC",
        (row["id"],),
    )

    evidence = [
        {
            "id": int(e["id"]),
            "file_name": e.get("file_name"),
            "file_type": e.get("file_type"),
            "media_kind": e.get("media_kind"),
            "file_size_bytes": int(e.get("file_size_bytes") or 0),
            "uploaded_at": _iso_utc(e.get("uploaded_at")),
            "url": f"/api/v1/evidence/{e['id']}/file",
        }
        for e in evidence_rows
    ]
    timeline = [
        {
            "id": int(t["id"]),
            "previous_status": t.get("previous_status"),
            "new_status": t.get("new_status"),
            "entry_kind": t.get("entry_kind") or "status_update",
            "remarks": t.get("remarks"),
            "is_internal": bool(t.get("is_internal")),
            "actor_name": t.get("actor_name"),
            "actor_role": t.get("actor_role"),
            "actor_depot": t.get("actor_depot"),
            "created_at": _iso_utc(t.get("created_at")),
        }
        for t in timeline_rows
    ]

    return success_response(
        data={
            "complaint": _serialize_complaint_row(row),
            "evidence": evidence,
            "timeline": timeline,
            "ai_classification": get_ai_classification_for_complaint(int(row["id"])),
        },
        message="Complaint investigation details retrieved.",
    )


@officer_bp.post("/complaints/<tracking_code>/accept")
@require_roles("officer", "admin")
def accept_assigned_complaint(tracking_code: str):
    row = _get_authorized_complaint_or_403(tracking_code)
    if row.get("status") in COMPLETED_STATUSES:
        raise ValidationError("Completed or rejected complaints cannot be re-accepted.")

    body = request.get_json(silent=True) or {}
    remarks = (body.get("remarks") or "").strip() or "Assignment accepted by transport officer; investigation initiated."
    prev_status = row.get("status") or "assigned"
    new_status = "investigation" if prev_status in PRE_INVESTIGATION_STATUSES else prev_status
    actor_id = int(g.current_actor["user_id"])
    now_str = _now_utc_str()

    def _op(cursor):
        cursor.execute(
            "UPDATE complaints SET officer_accepted_at = COALESCE(officer_accepted_at, %s), "
            "status = %s, updated_at = %s WHERE id = %s",
            (now_str, new_status, now_str, row["id"]),
        )
        cursor.execute(
            "INSERT INTO complaint_updates "
            "(complaint_id, actor_user_id, previous_status, new_status, entry_kind, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, 0, %s)",
            (row["id"], actor_id, prev_status, new_status, "acceptance", remarks, now_str),
        )
        _record_audit(
            cursor,
            actor_id,
            "OFFICER_ACCEPT_COMPLAINT",
            "complaint",
            row["tracking_code"],
            f"Officer accepted complaint {row['tracking_code']} ({prev_status} -> {new_status})",
            {"previous_status": prev_status, "new_status": new_status, "remarks": remarks},
        )
        notify_status_change(
            cursor,
            complaint_id=int(row["id"]),
            tracking_code=row["tracking_code"],
            reporter_user_id=row.get("reporter_user_id"),
            route_number=row.get("route_number") or "-",
            new_status=new_status,
        )

    run_in_transaction(_op)
    sync_complaint_to_mongo(int(row["id"]))
    return success_response(
        data={
            "tracking_code": row["tracking_code"],
            "previous_status": prev_status,
            "status": new_status,
            "officer_accepted_at": f"{now_str.replace(' ', 'T')}Z",
            "remarks": remarks,
        },
        message="Assigned complaint accepted for investigation.",
    )


@officer_bp.post("/complaints/<tracking_code>/notes")
@require_roles("officer", "admin")
def add_investigation_note(tracking_code: str):
    row = _get_authorized_complaint_or_403(tracking_code)
    body = request.get_json(silent=True) or {}
    note = (body.get("note") or body.get("remarks") or "").strip()
    if len(note) < 3:
        raise ValidationError(
            "Investigation note must be at least 3 characters.",
            details={"field": "note"},
        )
    is_internal = 1 if body.get("is_internal", True) else 0
    actor_id = int(g.current_actor["user_id"])
    now_str = _now_utc_str()
    current_status = row.get("status") or "investigation"

    def _op(cursor):
        cursor.execute("UPDATE complaints SET updated_at = %s WHERE id = %s", (now_str, row["id"]))
        cursor.execute(
            "INSERT INTO complaint_updates "
            "(complaint_id, actor_user_id, previous_status, new_status, entry_kind, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (row["id"], actor_id, current_status, current_status, "investigation_note", note, is_internal, now_str),
        )
        note_id = cursor.lastrowid
        _record_audit(
            cursor,
            actor_id,
            "OFFICER_ADD_NOTE",
            "complaint",
            row["tracking_code"],
            f"Added {'internal' if is_internal else 'public'} investigation note on {row['tracking_code']}",
            {"is_internal": bool(is_internal), "note_preview": note[:120]},
        )
        return note_id

    note_id = run_in_transaction(_op)
    sync_complaint_to_mongo(int(row["id"]))
    return success_response(
        data={
            "id": note_id,
            "tracking_code": row["tracking_code"],
            "entry_kind": "investigation_note",
            "remarks": note,
            "is_internal": bool(is_internal),
            "created_at": f"{now_str.replace(' ', 'T')}Z",
        },
        message="Investigation note recorded.",
        status_code=201,
    )


@officer_bp.post("/complaints/<tracking_code>/findings")
@require_roles("officer", "admin")
def record_investigation_findings(tracking_code: str):
    row = _get_authorized_complaint_or_403(tracking_code)
    body = request.get_json(silent=True) or {}
    findings = (body.get("investigation_findings") or body.get("findings") or "").strip()
    action_taken = (body.get("action_taken_summary") or body.get("action_taken") or "").strip() or None
    is_internal = 1 if body.get("is_internal", False) else 0

    if len(findings) < 5:
        raise ValidationError(
            "Investigation findings must be at least 5 characters.",
            details={"field": "investigation_findings"},
        )

    prev_status = row.get("status") or "assigned"
    if action_taken and prev_status in (PRE_INVESTIGATION_STATUSES | {"investigation"}):
        new_status = "action_taken"
    elif prev_status in PRE_INVESTIGATION_STATUSES:
        new_status = "investigation"
    else:
        new_status = prev_status

    actor_id = int(g.current_actor["user_id"])
    now_str = _now_utc_str()
    timeline_remark = f"Investigation Findings: {findings}" + (f" | Action Taken: {action_taken}" if action_taken else "")

    def _op(cursor):
        cursor.execute(
            "UPDATE complaints SET officer_accepted_at = COALESCE(officer_accepted_at, %s), "
            "investigation_findings = %s, action_taken_summary = COALESCE(%s, action_taken_summary), "
            "status = %s, updated_at = %s WHERE id = %s",
            (now_str, findings, action_taken, new_status, now_str, row["id"]),
        )
        cursor.execute(
            "INSERT INTO complaint_updates "
            "(complaint_id, actor_user_id, previous_status, new_status, entry_kind, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (row["id"], actor_id, prev_status, new_status, "findings", timeline_remark, is_internal, now_str),
        )
        _record_audit(
            cursor,
            actor_id,
            "OFFICER_RECORD_FINDINGS",
            "complaint",
            row["tracking_code"],
            f"Recorded investigation findings for {row['tracking_code']}",
            {"previous_status": prev_status, "new_status": new_status, "has_action_taken": bool(action_taken)},
        )
        if not is_internal and new_status != prev_status:
            notify_status_change(
                cursor,
                complaint_id=int(row["id"]),
                tracking_code=row["tracking_code"],
                reporter_user_id=row.get("reporter_user_id"),
                route_number=row.get("route_number") or "-",
                new_status=new_status,
            )

    run_in_transaction(_op)
    sync_complaint_to_mongo(int(row["id"]))
    return success_response(
        data={
            "tracking_code": row["tracking_code"],
            "status": new_status,
            "investigation_findings": findings,
            "action_taken_summary": action_taken or row.get("action_taken_summary"),
        },
        message="Investigation findings saved.",
    )


@officer_bp.post("/complaints/<tracking_code>/request-info")
@require_roles("officer", "admin")
def request_additional_info(tracking_code: str):
    row = _get_authorized_complaint_or_403(tracking_code)
    if row.get("status") in COMPLETED_STATUSES:
        raise ValidationError("Cannot request additional information on a closed or resolved complaint.")

    body = request.get_json(silent=True) or {}
    message_text = (body.get("message") or body.get("remarks") or "").strip()
    if len(message_text) < 5:
        raise ValidationError(
            "Please provide clear instructions (at least 5 characters) for the information requested.",
            details={"field": "message"},
        )

    prev_status = row.get("status") or "investigation"
    actor_id = int(g.current_actor["user_id"])
    now_str = _now_utc_str()
    public_remark = f"Additional Information Requested: {message_text}"

    def _op(cursor):
        cursor.execute(
            "UPDATE complaints SET info_requested_at = %s, info_request_note = %s, updated_at = %s WHERE id = %s",
            (now_str, message_text, now_str, row["id"]),
        )
        cursor.execute(
            "INSERT INTO complaint_updates "
            "(complaint_id, actor_user_id, previous_status, new_status, entry_kind, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, 0, %s)",
            (row["id"], actor_id, prev_status, prev_status, "info_request", public_remark, now_str),
        )
        _record_audit(
            cursor,
            actor_id,
            "OFFICER_REQUEST_INFO",
            "complaint",
            row["tracking_code"],
            f"Requested additional passenger information for {row['tracking_code']}",
            {"message": message_text[:160]},
        )
        notify_status_change(
            cursor,
            complaint_id=int(row["id"]),
            tracking_code=row["tracking_code"],
            reporter_user_id=row.get("reporter_user_id"),
            route_number=row.get("route_number") or "-",
            new_status=prev_status,
            entry_kind="info_request",
        )

    run_in_transaction(_op)
    sync_complaint_to_mongo(int(row["id"]))
    return success_response(
        data={
            "tracking_code": row["tracking_code"],
            "info_requested_at": f"{now_str.replace(' ', 'T')}Z",
            "info_request_note": message_text,
        },
        message="Information request logged on complaint timeline.",
    )


@officer_bp.patch("/complaints/<tracking_code>/status")
@require_roles("officer", "admin")
def update_complaint_status(tracking_code: str):
    row = _get_authorized_complaint_or_403(tracking_code)
    body = request.get_json(silent=True) or {}
    new_status = (body.get("status") or "").strip()
    remarks = (body.get("remarks") or "").strip()
    action_taken = (body.get("action_taken_summary") or body.get("action_taken") or "").strip() or None
    findings = (body.get("investigation_findings") or "").strip() or None
    closure_reason = (body.get("closure_reason") or "").strip() or None
    is_internal = 1 if body.get("is_internal") else 0

    if new_status not in OFFICER_ALLOWED_STATUSES:
        raise ValidationError(
            "Unsupported officer status transition value.",
            details={"field": "status", "allowed": sorted(OFFICER_ALLOWED_STATUSES)},
        )
    if len(remarks) < 3:
        raise ValidationError("Action-taken or status remarks are required (minimum 3 characters).", details={"field": "remarks"})
    if new_status == "rejected" and not (closure_reason or remarks):
        raise ValidationError("Rejection reason is required.", details={"field": "closure_reason"})

    prev_status = row["status"]
    actor_id = int(g.current_actor["user_id"])
    now_str = _now_utc_str()
    effective_closure = closure_reason or (remarks if new_status in COMPLETED_STATUSES else None)
    effective_action = action_taken or (
        None
        if row.get("action_taken_summary")
        else (remarks if new_status in {"action_taken", "resolved", "closed"} else None)
    )

    def _op(cursor):
        cursor.execute(
            "UPDATE complaints SET officer_accepted_at = COALESCE(officer_accepted_at, %s), "
            "status = %s, action_taken_summary = COALESCE(%s, action_taken_summary), "
            "investigation_findings = COALESCE(%s, investigation_findings), "
            "closure_reason = COALESCE(%s, closure_reason), updated_at = %s WHERE id = %s",
            (now_str, new_status, effective_action, findings, effective_closure, now_str, row["id"]),
        )
        cursor.execute(
            "INSERT INTO complaint_updates "
            "(complaint_id, actor_user_id, previous_status, new_status, entry_kind, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (row["id"], actor_id, prev_status, new_status, "status_update", remarks, is_internal, now_str),
        )
        _record_audit(
            cursor,
            actor_id,
            "OFFICER_UPDATE_STATUS",
            "complaint",
            row["tracking_code"],
            f"Officer updated {row['tracking_code']} status: {prev_status} -> {new_status}",
            {
                "previous_status": prev_status,
                "new_status": new_status,
                "remarks": remarks,
                "is_internal": bool(is_internal),
            },
        )
        if not is_internal:
            notify_status_change(
                cursor,
                complaint_id=int(row["id"]),
                tracking_code=row["tracking_code"],
                reporter_user_id=row.get("reporter_user_id"),
                route_number=row.get("route_number") or "-",
                new_status=new_status,
            )

    run_in_transaction(_op)
    sync_complaint_to_mongo(int(row["id"]))
    return success_response(
        data={
            "tracking_code": row["tracking_code"],
            "previous_status": prev_status,
            "status": new_status,
            "action_taken_summary": effective_action or row.get("action_taken_summary"),
            "remarks": remarks,
        },
        message="Complaint status updated.",
    )


@officer_bp.patch("/complaints/<tracking_code>/department")
@require_roles("officer", "admin")
def assign_complaint_department(tracking_code: str):
    """Assign or re-route a complaint to its responsible Tamil Nadu transport department."""
    row = _get_authorized_complaint_or_403(tracking_code)
    body = request.get_json(silent=True) or {}
    dept_code = (body.get("department_code") or "").strip().upper()
    bus_operator = (body.get("bus_operator") or "").strip() or None
    remarks = (body.get("remarks") or "").strip()

    dept = get_department_by_code(dept_code) if dept_code else None
    if dept_code and not dept:
        raise ValidationError("Invalid transport department code.", details={"field": "department_code"})

    if dept:
        resolved = resolve_department_routing(
            bus_operator=bus_operator,
            route_number=row.get("route_number"),
            district=row.get("district"),
            town_area=row.get("town_area"),
            boarding_stop=row.get("boarding_stop"),
            category=row.get("category"),
        )
        resolved["department_code"] = dept["department_code"]
        resolved["department_name"] = dept["department_name"]
        resolved["authority_office"] = (body.get("authority_office") or "").strip() or dept["authority_office"]
    else:
        resolved = resolve_department_routing(
            bus_operator=bus_operator,
            route_number=row.get("route_number"),
            district=row.get("district"),
            town_area=row.get("town_area"),
            boarding_stop=row.get("boarding_stop"),
            category=row.get("category"),
        )

    actor_id = int(g.current_actor["user_id"])
    now_str = _now_utc_str()
    note = remarks or f"Assigned to department {resolved['department_name']} ({resolved['department_code']})."

    def _op(cursor):
        upsert_complaint_routing(
            cursor,
            complaint_id=int(row["id"]),
            tracking_code=row["tracking_code"],
            bus_operator=bus_operator,
            route_number=row.get("route_number"),
            district=row.get("district"),
            town_area=row.get("town_area"),
            boarding_stop=row.get("boarding_stop"),
            category=row.get("category"),
            department_override=resolved,
        )
        cursor.execute(
            "INSERT INTO complaint_updates (complaint_id, actor_user_id, previous_status, new_status, entry_kind, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (row["id"], actor_id, row["status"], row["status"], "department_routing", note, 0, now_str),
        )
        _record_audit(
            cursor,
            actor_id,
            "ASSIGN_DEPARTMENT",
            "complaint",
            row["tracking_code"],
            f"Assigned {row['tracking_code']} to {resolved['department_code']}",
            {"department_code": resolved["department_code"], "department_name": resolved["department_name"]},
        )
        notify_department_forwarded(
            cursor,
            complaint_id=int(row["id"]),
            tracking_code=row["tracking_code"],
            reporter_user_id=row.get("reporter_user_id"),
            department_name=resolved["department_name"],
        )

    run_in_transaction(_op)
    sync_complaint_to_mongo(int(row["id"]))
    return success_response(
        data={
            "tracking_code": row["tracking_code"],
            "department_routing": get_routing_for_complaint(int(row["id"]), complaint_row=row),
        },
        message="Complaint assigned to transport department.",
    )


@officer_bp.post("/complaints/<tracking_code>/escalate")
@require_roles("officer", "admin")
def escalate_officer_complaint(tracking_code: str):
    """Escalate an overdue or safety-critical complaint to urgent supervisory review."""
    row = _get_authorized_complaint_or_403(tracking_code)
    if row.get("status") in COMPLETED_STATUSES:
        raise ValidationError("Resolved or closed complaints cannot be escalated.")

    body = request.get_json(silent=True) or {}
    reason = (body.get("reason") or "").strip() or "Escalated for overdue supervisory action."
    if len(reason) < 5:
        raise ValidationError("Please provide an escalation reason (minimum 5 characters).", details={"field": "reason"})

    prev_status = row["status"]
    actor_id = int(g.current_actor["user_id"])
    now_str = _now_utc_str()

    def _op(cursor):
        upsert_complaint_routing(
            cursor,
            complaint_id=int(row["id"]),
            tracking_code=row["tracking_code"],
            route_number=row.get("route_number"),
            district=row.get("district"),
            town_area=row.get("town_area"),
            boarding_stop=row.get("boarding_stop"),
            category=row.get("category"),
        )
        cursor.execute(
            "UPDATE complaints SET status = 'urgent', priority = 'high', updated_at = %s WHERE id = %s",
            (now_str, row["id"]),
        )
        cursor.execute(
            "UPDATE complaint_department_routing SET escalated_at = %s, escalation_reason = %s, escalated_by = %s, updated_at = %s WHERE complaint_id = %s",
            (now_str, reason[:500], actor_id, now_str, row["id"]),
        )
        cursor.execute(
            "INSERT INTO complaint_updates (complaint_id, actor_user_id, previous_status, new_status, entry_kind, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (row["id"], actor_id, prev_status, "urgent", "escalation", f"Escalated to urgent: {reason}", 0, now_str),
        )
        _record_audit(
            cursor,
            actor_id,
            "OFFICER_ESCALATE_COMPLAINT",
            "complaint",
            row["tracking_code"],
            f"Escalated {row['tracking_code']} to urgent priority",
            {"previous_status": prev_status, "reason": reason},
        )
        notify_complaint_escalated(
            cursor,
            complaint_id=int(row["id"]),
            tracking_code=row["tracking_code"],
            reporter_user_id=row.get("reporter_user_id"),
            assigned_officer_id=row.get("assigned_officer_id"),
            reason=reason,
        )

    run_in_transaction(_op)
    sync_complaint_to_mongo(int(row["id"]))
    return success_response(
        data={"tracking_code": row["tracking_code"], "status": "urgent", "escalated_at": f"{now_str.replace(' ', 'T')}Z", "escalation_reason": reason},
        message="Complaint escalated to urgent supervisory review.",
    )


@officer_bp.get("/report")
@require_roles("officer", "admin")
def generate_officer_report():
    """Generate downloadable CSV or JSON summary report for the officer's queue."""
    actor = g.current_actor
    if actor["role"] == "officer":
        rows = query_all(
            "SELECT c.*, u.full_name AS assigned_officer_name, u.depot_code AS assigned_officer_depot "
            "FROM complaints c LEFT JOIN users u ON u.id = c.assigned_officer_id "
            "WHERE c.assigned_officer_id = %s ORDER BY c.updated_at DESC",
            (actor["user_id"],),
        )
    else:
        rows = query_all(
            "SELECT c.*, u.full_name AS assigned_officer_name, u.depot_code AS assigned_officer_depot "
            "FROM complaints c LEFT JOIN users u ON u.id = c.assigned_officer_id "
            "WHERE c.tracking_code IS NOT NULL ORDER BY c.updated_at DESC"
        )

    enriched = [_serialize_complaint_row(r) for r in rows]
    fmt = (request.args.get("format") or "json").strip().lower()
    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "Tracking Code",
            "Status",
            "Priority",
            "Category",
            "Route",
            "District",
            "Bus Stop",
            "Department Assigned",
            "External Submission Confirmed",
            "Action Taken",
            "Created At",
        ])
        for item in enriched:
            dept = item.get("department_routing") or {}
            writer.writerow([
                item.get("tracking_code") or "",
                item.get("status") or "",
                item.get("priority") or "",
                item.get("category") or "",
                item.get("route_number") or "",
                item.get("district") or "",
                item.get("boarding_stop") or "",
                dept.get("department_name") or "",
                "Yes" if dept.get("external_submission_confirmed") else "No",
                item.get("action_taken_summary") or "",
                item.get("created_at") or "",
            ])
        return Response(
            buf.getvalue(),
            status=200,
            mimetype="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="officer-grievance-report.csv"'},
        )

    return success_response(
        data={
            "generated_at": f"{_now_utc_str().replace(' ', 'T')}Z",
            "metrics": _compute_metrics(rows),
            "total_cases": len(enriched),
            "cases": enriched,
        },
        message="Officer grievance report generated.",
    )


@officer_bp.get("/evidence")
@require_roles("officer", "admin")
def list_assigned_evidence():
    actor = g.current_actor
    media_kind = request.args.get("media_kind", "").strip()

    if actor["role"] == "officer":
        rows = query_all(
            "SELECT ce.id, ce.complaint_id, ce.file_name, ce.file_type, ce.media_kind, ce.file_size_bytes, "
            "ce.uploaded_at, c.tracking_code, c.category, c.route_number, c.district, c.status AS complaint_status "
            "FROM complaint_evidence ce "
            "JOIN complaints c ON c.id = ce.complaint_id "
            "WHERE c.assigned_officer_id = %s "
            "ORDER BY ce.uploaded_at DESC, ce.id DESC",
            (actor["user_id"],),
        )
    else:
        rows = query_all(
            "SELECT ce.id, ce.complaint_id, ce.file_name, ce.file_type, ce.media_kind, ce.file_size_bytes, "
            "ce.uploaded_at, c.tracking_code, c.category, c.route_number, c.district, c.status AS complaint_status "
            "FROM complaint_evidence ce "
            "JOIN complaints c ON c.id = ce.complaint_id "
            "ORDER BY ce.uploaded_at DESC, ce.id DESC"
        )

    if media_kind:
        rows = [r for r in rows if r.get("media_kind") == media_kind]

    items = [
        {
            "id": int(r["id"]),
            "complaint_id": int(r["complaint_id"]),
            "tracking_code": r.get("tracking_code"),
            "category": r.get("category"),
            "route_number": r.get("route_number"),
            "district": r.get("district"),
            "complaint_status": r.get("complaint_status"),
            "file_name": r.get("file_name"),
            "file_type": r.get("file_type"),
            "media_kind": r.get("media_kind"),
            "file_size_bytes": int(r.get("file_size_bytes") or 0),
            "uploaded_at": _iso_utc(r.get("uploaded_at")),
            "url": f"/api/v1/evidence/{r['id']}/file",
        }
        for r in rows
    ]
    return success_response(data={"items": items}, message="Assigned evidence retrieved.")


@officer_bp.get("/profile")
@require_roles("officer", "admin")
def get_officer_profile():
    actor_id = int(g.current_actor["user_id"])
    user = query_one(
        "SELECT id, full_name, email, phone, depot_code, preferred_language, role, created_at, last_login_at "
        "FROM users WHERE id = %s LIMIT 1",
        (actor_id,),
    )
    if not user:
        raise NotFoundError("Officer account not found.")

    assigned_rows = query_all(
        "SELECT status, officer_accepted_at FROM complaints WHERE assigned_officer_id = %s",
        (actor_id,),
    )
    return success_response(
        data={
            "profile": {
                "id": int(user["id"]),
                "officer_identifier": _format_officer_identifier(user),
                "full_name": user.get("full_name"),
                "email": user.get("email"),
                "phone": user.get("phone"),
                "depot_code": user.get("depot_code") or "Unassigned",
                "preferred_language": user.get("preferred_language") or "en",
                "role": user.get("role"),
                "created_at": _iso_utc(user.get("created_at")),
                "last_login_at": _iso_utc(user.get("last_login_at")),
            },
            "metrics": _compute_metrics(assigned_rows),
        },
        message="Officer profile retrieved.",
    )


@officer_bp.patch("/profile")
@require_roles("officer", "admin")
def update_officer_profile():
    actor_id = int(g.current_actor["user_id"])
    body = request.get_json(silent=True) or {}
    full_name = (body.get("full_name") or "").strip()
    preferred_language = (body.get("preferred_language") or "en").strip()
    if len(full_name) < 2:
        raise ValidationError("Full name must be at least 2 characters.", details={"field": "full_name"})
    if preferred_language not in {"en", "ta"}:
        preferred_language = "en"

    execute_write(
        "UPDATE users SET full_name = %s, preferred_language = %s WHERE id = %s",
        (full_name, preferred_language, actor_id),
    )
    return get_officer_profile()
