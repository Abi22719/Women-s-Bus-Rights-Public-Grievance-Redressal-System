"""Admin dashboard, complaint management, officer assignment, analytics, audit logs, and settings blueprint."""

from collections import defaultdict
import csv
from datetime import datetime, timedelta, timezone
import io
import json
from flask import Blueprint, Response, g, request
from app.auth.security import (
    hash_password,
    is_valid_email,
    is_valid_phone,
    normalize_phone,
    validate_password_strength,
)
from app.ai.service import get_ai_classification_for_complaint
from app.ai.recurrence import detect_repeated_complaints
from app.common.decorators import require_roles
from app.notifications.service import (
    notify_complaint_escalated,
    notify_department_forwarded,
    notify_officer_assigned,
    notify_status_change,
)
from app.routing.rules import get_department_by_code, resolve_department_routing
from app.routing.service import (
    get_routing_for_complaint,
    sync_complaint_to_mongo,
    upsert_complaint_routing,
)
from app.common.responses import success_response
from app.database import execute_write, query_all, query_one, run_in_transaction
from app.errors import ConflictError, NotFoundError, ValidationError
from app.locations.routes import TAMIL_NADU_DISTRICTS

admin_bp = Blueprint("admin", __name__, url_prefix="/api/v1/admin")

VALID_ROLES = {"citizen", "officer", "admin"}
VALID_STATUSES = {
    "submitted",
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
DEFAULT_SETTINGS = {
    "sla_overdue_days": "7",
    "max_evidence_files": "5",
    "require_rejection_reason": "1",
    "allow_anonymous_complaints": "1",
    "recurrence_similarity_threshold": "0.55",
    "recurrence_window_days": "14",
}


def _iso_utc(value) -> str | None:
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        text = value.isoformat()
        return f"{text}Z" if value.tzinfo is None else text
    return str(value)


def _as_naive_utc(value) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError:
        return None


def _get_settings_map() -> dict[str, str]:
    rows = query_all("SELECT setting_key, setting_value FROM admin_settings")
    merged = dict(DEFAULT_SETTINGS)
    for row in rows:
        key = row.get("setting_key")
        if key:
            merged[key] = str(row.get("setting_value") or "")
    return merged


def _get_sla_days(settings_map: dict | None = None) -> int:
    cfg = settings_map if settings_map is not None else _get_settings_map()
    try:
        return max(1, min(90, int(cfg.get("sla_overdue_days", "7"))))
    except (TypeError, ValueError):
        return 7


def _is_overdue(row: dict, now_utc: datetime, sla_days: int) -> bool:
    if row.get("status") in {"resolved", "closed", "rejected"}:
        return False
    created_dt = _as_naive_utc(row.get("created_at"))
    if created_dt is None:
        return False
    return created_dt < (now_utc - timedelta(days=sla_days))


def _record_audit(
    cursor_or_none,
    actor_id: int | None,
    action_type: str,
    target_type: str,
    target_id: str,
    summary: str,
    details: dict | None = None,
) -> None:
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    ip_addr = (request.remote_addr or "")[:64] if request else ""
    payload = json.dumps(details or {}, ensure_ascii=False)
    sql = (
        "INSERT INTO admin_audit_logs "
        "(actor_user_id, action_type, target_type, target_id, summary, details_json, ip_address, created_at) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)"
    )
    params = (actor_id, action_type, target_type, str(target_id)[:64], summary[:255], payload, ip_addr, now_str)
    if cursor_or_none is not None:
        cursor_or_none.execute(sql, params)
    else:
        execute_write(sql, params)


def _format_officer_identifier(user_row: dict) -> str:
    depot = (user_row.get("depot_code") or "").strip()
    uid = int(user_row.get("id") or 0)
    return f"OFF-{uid:04d} ({depot})" if depot else f"OFF-{uid:04d}"


@admin_bp.get("/overview")
@require_roles("admin")
def get_admin_overview():
    rows = query_all(
        "SELECT id, tracking_code, category, district, route_number, status, priority, created_at, updated_at "
        "FROM complaints WHERE tracking_code IS NOT NULL ORDER BY created_at DESC"
    )
    settings_map = _get_settings_map()
    sla_days = _get_sla_days(settings_map)
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)

    total = len(rows)
    new_count = 0
    under_review_count = 0
    assigned_count = 0
    resolved_count = 0
    rejected_count = 0
    urgent_count = 0
    overdue_count = 0

    by_category_map = defaultdict(int)
    by_district_map = defaultdict(lambda: {"count": 0, "resolved_count": 0})
    by_route_map = defaultdict(lambda: {"count": 0, "resolved_count": 0})
    by_month_map = defaultdict(lambda: {"total": 0, "resolved": 0})
    resolution_hours = []

    for r in rows:
        st = (r.get("status") or "submitted").lower()
        prio = (r.get("priority") or "medium").lower()
        is_res = st in {"resolved", "closed"}
        if st in {"submitted", "received"}:
            new_count += 1
        elif st == "under_review":
            under_review_count += 1
        elif st in {"assigned", "investigation", "action_taken"}:
            assigned_count += 1
        elif is_res:
            resolved_count += 1
        elif st == "rejected":
            rejected_count += 1

        if prio in {"high", "critical"} or st == "urgent":
            urgent_count += 1
        if _is_overdue(r, now_utc, sla_days):
            overdue_count += 1

        cat = r.get("category") or "other_bus_issue"
        by_category_map[cat] += 1

        dist = (r.get("district") or "").strip() or "Unspecified"
        by_district_map[dist]["count"] += 1
        if is_res:
            by_district_map[dist]["resolved_count"] += 1

        rt = (r.get("route_number") or "").strip() or "-"
        by_route_map[rt]["count"] += 1
        if is_res:
            by_route_map[rt]["resolved_count"] += 1

        created_dt = _as_naive_utc(r.get("created_at"))
        updated_dt = _as_naive_utc(r.get("updated_at"))
        if created_dt:
            mkey = created_dt.strftime("%Y-%m")
            by_month_map[mkey]["total"] += 1
            if is_res:
                by_month_map[mkey]["resolved"] += 1
            if is_res and updated_dt and updated_dt >= created_dt:
                resolution_hours.append((updated_dt - created_dt).total_seconds() / 3600.0)

    by_category = sorted(
        [{"category": k, "count": v} for k, v in by_category_map.items()],
        key=lambda x: x["count"],
        reverse=True,
    )
    by_district = sorted(
        [{"district": k, "count": v["count"], "resolved_count": v["resolved_count"]} for k, v in by_district_map.items()],
        key=lambda x: x["count"],
        reverse=True,
    )
    by_route = sorted(
        [{"route_number": k, "count": v["count"], "resolved_count": v["resolved_count"]} for k, v in by_route_map.items()],
        key=lambda x: x["count"],
        reverse=True,
    )[:15]
    by_month = [
        {"month": k, "total": by_month_map[k]["total"], "resolved": by_month_map[k]["resolved"]}
        for k in sorted(by_month_map.keys())
    ]

    resolution_rate_pct = round((resolved_count / total) * 100, 1) if total > 0 else 0.0
    avg_resolution_hours = round(sum(resolution_hours) / len(resolution_hours), 1) if resolution_hours else 0.0

    return success_response(
        data={
            "admin": g.current_actor,
            "metrics": {
                "total_complaints": total,
                "new_complaints": new_count,
                "under_review_count": under_review_count,
                "assigned_count": assigned_count,
                "resolved_count": resolved_count,
                "overdue_count": overdue_count,
                "rejected_count": rejected_count,
                "urgent_count": urgent_count,
                "active_count": new_count + under_review_count + assigned_count,
                "sla_overdue_days": sla_days,
            },
            "by_category": by_category,
            "by_month": by_month,
            "by_district": by_district,
            "by_route": by_route,
            "resolution_stats": {
                "resolution_rate_pct": resolution_rate_pct,
                "avg_resolution_hours": avg_resolution_hours,
                "resolved_count": resolved_count,
                "rejected_count": rejected_count,
            },
        },
        message="Admin overview metrics retrieved.",
    )


@admin_bp.get("/complaints")
@require_roles("admin")
def list_admin_complaints():
    q = (request.args.get("q") or "").strip().lower()
    status_filter = (request.args.get("status") or "").strip().lower()
    category_filter = (request.args.get("category") or "").strip()
    district_filter = (request.args.get("district") or "").strip()
    date_from = (request.args.get("date_from") or "").strip()
    date_to = (request.args.get("date_to") or "").strip()
    overdue_only = request.args.get("overdue_only") in {"1", "true", "yes"}
    officer_filter = (request.args.get("officer_id") or "").strip()
    page = max(1, int(request.args.get("page") or 1))
    page_size = min(50, max(1, int(request.args.get("page_size") or 10)))

    sla_days = _get_sla_days()
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)

    complaints = query_all(
        "SELECT id, tracking_code, assigned_officer_id, route_number, district, town_area, boarding_stop, "
        "incident_time, category, priority, status, language_code, is_anonymous, assigned_at, closure_reason, "
        "created_at, updated_at "
        "FROM complaints WHERE tracking_code IS NOT NULL ORDER BY created_at DESC"
    )
    users = query_all("SELECT id, full_name, role, depot_code FROM users")
    user_map = {int(u["id"]): u for u in users if u.get("id") is not None}

    evidence_rows = query_all("SELECT id, complaint_id FROM complaint_evidence")
    ev_counts = defaultdict(int)
    for ev in evidence_rows:
        ev_counts[int(ev["complaint_id"])] += 1

    from_dt = _as_naive_utc(f"{date_from} 00:00:00") if date_from else None
    to_dt = _as_naive_utc(f"{date_to} 23:59:59") if date_to else None

    filtered = []
    for row in complaints:
        st = (row.get("status") or "").lower()
        if status_filter:
            if status_filter == "new":
                if st not in {"submitted", "received"}:
                    continue
            elif st != status_filter:
                continue
        if category_filter and row.get("category") != category_filter:
            continue
        if district_filter and (row.get("district") or "").lower() != district_filter.lower():
            continue
        if officer_filter and str(row.get("assigned_officer_id") or "") != officer_filter:
            continue

        created_dt = _as_naive_utc(row.get("created_at"))
        if from_dt and created_dt and created_dt < from_dt:
            continue
        if to_dt and created_dt and created_dt > to_dt:
            continue

        overdue_flag = _is_overdue(row, now_utc, sla_days)
        if overdue_only and not overdue_flag:
            continue

        if q:
            hay = " ".join(
                str(row.get(k) or "") for k in ("tracking_code", "route_number", "district", "town_area", "boarding_stop")
            ).lower()
            if q not in hay:
                continue

        oid = row.get("assigned_officer_id")
        officer_obj = user_map.get(int(oid)) if oid is not None else None
        filtered.append(
            {
                "id": int(row["id"]),
                "tracking_code": row["tracking_code"],
                "route_number": row.get("route_number"),
                "district": row.get("district"),
                "town_area": row.get("town_area"),
                "boarding_stop": row.get("boarding_stop"),
                "category": row.get("category"),
                "priority": row.get("priority"),
                "status": row.get("status"),
                "is_anonymous": bool(row.get("is_anonymous")),
                "assigned_officer_id": int(oid) if oid is not None else None,
                "assigned_officer_identifier": _format_officer_identifier(officer_obj) if officer_obj else None,
                "assigned_officer_name": officer_obj.get("full_name") if officer_obj else None,
                "assigned_at": _iso_utc(row.get("assigned_at")),
                "closure_reason": row.get("closure_reason"),
                "is_overdue": overdue_flag,
                "evidence_count": ev_counts[int(row["id"])],
                "incident_time": _iso_utc(row.get("incident_time")),
                "created_at": _iso_utc(row.get("created_at")),
                "updated_at": _iso_utc(row.get("updated_at")),
            }
        )

    total = len(filtered)
    total_pages = max(1, (total + page_size - 1) // page_size)
    page = min(page, total_pages)
    start = (page - 1) * page_size
    page_items = filtered[start : start + page_size]

    return success_response(
        data={
            "complaints": page_items,
            "pagination": {
                "page": page,
                "page_size": page_size,
                "total": total,
                "total_pages": total_pages,
            },
        },
        message="Admin complaints list retrieved.",
    )


@admin_bp.get("/complaints/<tracking_code>")
@require_roles("admin")
def get_admin_complaint_detail(tracking_code: str):
    code = tracking_code.strip().upper()
    row = query_one(
        "SELECT id, tracking_code, reporter_user_id, assigned_officer_id, bus_registration, route_number, "
        "district, town_area, boarding_stop, latitude, longitude, location_source, incident_time, category, "
        "priority, status, language_code, description, is_anonymous, assigned_at, closure_reason, created_at, updated_at "
        "FROM complaints WHERE tracking_code = %s LIMIT 1",
        (code,),
    )
    if not row:
        raise NotFoundError(f"Complaint '{code}' was not found.")

    officer_obj = None
    if row.get("assigned_officer_id") is not None:
        officer_obj = query_one(
            "SELECT id, full_name, role, depot_code FROM users WHERE id = %s LIMIT 1",
            (row["assigned_officer_id"],),
        )

    evidence_rows = query_all(
        "SELECT id, file_name, file_type, media_kind, file_size_bytes, scan_status, storage_path, notes, uploaded_at "
        "FROM complaint_evidence WHERE complaint_id = %s ORDER BY uploaded_at ASC",
        (row["id"],),
    )
    evidence_list = []
    for ev in evidence_rows:
        item = dict(ev)
        item["has_file"] = bool(item.pop("storage_path", None))
        item["uploaded_at"] = _iso_utc(item.get("uploaded_at"))
        evidence_list.append(item)

    update_rows = query_all(
        "SELECT cu.id, cu.previous_status, cu.new_status, cu.remarks, cu.is_internal, cu.created_at, "
        "u.full_name AS actor_name, u.role AS actor_role, u.depot_code AS actor_depot "
        "FROM complaint_updates cu "
        "LEFT JOIN users u ON u.id = cu.actor_user_id "
        "WHERE cu.complaint_id = %s ORDER BY cu.created_at ASC, cu.id ASC",
        (row["id"],),
    )
    timeline = []
    for item in update_rows:
        timeline.append(
            {
                "id": item.get("id"),
                "previous_status": item.get("previous_status"),
                "new_status": item.get("new_status"),
                "remarks": item.get("remarks"),
                "is_internal": bool(item.get("is_internal")),
                "actor_name": item.get("actor_name"),
                "actor_role": item.get("actor_role"),
                "actor_depot": item.get("actor_depot"),
                "created_at": _iso_utc(item.get("created_at")),
            }
        )

    detail = {
        "id": int(row["id"]),
        "tracking_code": row["tracking_code"],
        "bus_registration": row.get("bus_registration"),
        "route_number": row.get("route_number"),
        "district": row.get("district"),
        "town_area": row.get("town_area"),
        "boarding_stop": row.get("boarding_stop"),
        "latitude": float(row["latitude"]) if row.get("latitude") is not None else None,
        "longitude": float(row["longitude"]) if row.get("longitude") is not None else None,
        "location_source": row.get("location_source"),
        "category": row.get("category"),
        "priority": row.get("priority"),
        "status": row.get("status"),
        "language_code": row.get("language_code"),
        "description": row.get("description"),
        "is_anonymous": bool(row.get("is_anonymous")),
        "assigned_officer_id": int(row["assigned_officer_id"]) if row.get("assigned_officer_id") is not None else None,
        "assigned_officer_name": officer_obj.get("full_name") if officer_obj else None,
        "assigned_officer_identifier": _format_officer_identifier(officer_obj) if officer_obj else None,
        "assigned_at": _iso_utc(row.get("assigned_at")),
        "closure_reason": row.get("closure_reason"),
        "incident_time": _iso_utc(row.get("incident_time")),
        "created_at": _iso_utc(row.get("created_at")),
        "updated_at": _iso_utc(row.get("updated_at")),
    }

    return success_response(
        data={
            "complaint": detail,
            "evidence": evidence_list,
            "timeline": timeline,
            "ai_classification": get_ai_classification_for_complaint(int(row["id"])),
        },
        message="Admin complaint detail loaded.",
    )


@admin_bp.post("/complaints/<tracking_code>/assign")
@require_roles("admin")
def assign_complaint_officer(tracking_code: str):
    code = tracking_code.strip().upper()
    body = request.get_json(silent=True) or {}
    officer_id = body.get("officer_id")
    remarks = (body.get("remarks") or "").strip()

    try:
        officer_uid = int(officer_id)
    except (TypeError, ValueError) as exc:
        raise ValidationError("Please select an authorized transport officer.", details={"field": "officer_id"}) from exc

    officer = query_one(
        "SELECT id, full_name, role, depot_code, is_active FROM users WHERE id = %s LIMIT 1",
        (officer_uid,),
    )
    if not officer or not officer.get("is_active") or officer.get("role") != "officer":
        raise ValidationError(
            "Cases can only be assigned to active, authorized Transport Officers.",
            details={"field": "officer_id", "code": "UNAUTHORIZED_OFFICER_TARGET"},
        )

    admin_id = int(g.current_actor["user_id"])
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    officer_ident = _format_officer_identifier(officer)
    note_text = remarks or f"Assigned to {officer['full_name']} ({officer_ident}) by administrator."

    def _assign_tx(cursor):
        cursor.execute(
            "SELECT id, status, reporter_user_id, assigned_officer_id, route_number, district "
            "FROM complaints WHERE tracking_code = %s LIMIT 1",
            (code,),
        )
        comp = cursor.fetchone()
        if not comp:
            raise NotFoundError(f"Complaint '{code}' was not found.")

        prev_status = comp.get("status") or "submitted"
        prev_officer_id = comp.get("assigned_officer_id")
        next_status = "assigned" if prev_status in {"submitted", "received", "under_review"} else prev_status

        cursor.execute(
            "UPDATE complaints SET assigned_officer_id = %s, assigned_at = %s, status = %s, updated_at = %s WHERE id = %s",
            (officer_uid, now_str, next_status, now_str, comp["id"]),
        )
        cursor.execute(
            "INSERT INTO complaint_updates (complaint_id, actor_user_id, previous_status, new_status, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (comp["id"], admin_id, prev_status, next_status, note_text, 0, now_str),
        )
        _record_audit(
            cursor,
            admin_id,
            "ASSIGN_OFFICER",
            "complaint",
            code,
            f"Assigned {code} to {officer_ident}",
            {"officer_id": officer_uid, "previous_status": prev_status, "new_status": next_status},
        )
        notify_officer_assigned(
            cursor,
            complaint_id=int(comp["id"]),
            tracking_code=code,
            reporter_user_id=comp.get("reporter_user_id"),
            route_number=comp.get("route_number") or "-",
            district=comp.get("district"),
            new_officer_id=officer_uid,
            new_officer_name=officer["full_name"],
            previous_officer_id=prev_officer_id,
        )
        return {"status": next_status}

    res = run_in_transaction(_assign_tx)
    comp_row = query_one("SELECT id FROM complaints WHERE tracking_code = %s LIMIT 1", (code,))
    if comp_row:
        sync_complaint_to_mongo(int(comp_row["id"]))
    return success_response(
        data={
            "tracking_code": code,
            "officer_id": officer_uid,
            "officer_identifier": officer_ident,
            "officer_name": officer["full_name"],
            "assigned_at": f"{now_str.replace(' ', 'T')}Z",
            "status": res["status"],
        },
        message="Complaint assigned to authorized officer.",
    )


@admin_bp.patch("/complaints/<tracking_code>/status")
@require_roles("admin")
def admin_update_complaint_status(tracking_code: str):
    code = tracking_code.strip().upper()
    body = request.get_json(silent=True) or {}
    new_status = (body.get("status") or "").strip().lower()
    remarks = (body.get("remarks") or "").strip()
    reason = (body.get("reason") or remarks).strip()

    errors = []
    if new_status not in VALID_STATUSES:
        errors.append({"field": "status", "message": "Invalid complaint status selected."})
    if len(remarks) < 5:
        errors.append({"field": "remarks", "message": "Official remarks must be at least 5 characters."})
    if new_status in {"rejected", "closed", "resolved"} and len(reason) < 5:
        errors.append({"field": "reason", "message": "A clear explanation is required for resolution, closure, or rejection."})
    if errors:
        raise ValidationError("Invalid status update.", details=errors)

    admin_id = int(g.current_actor["user_id"])
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    closure_reason = reason[:500] if new_status in {"rejected", "closed", "resolved"} else None

    def _status_tx(cursor):
        cursor.execute(
            "SELECT id, status, reporter_user_id, route_number FROM complaints WHERE tracking_code = %s LIMIT 1",
            (code,),
        )
        comp = cursor.fetchone()
        if not comp:
            raise NotFoundError(f"Complaint '{code}' was not found.")
        prev_status = comp.get("status")

        cursor.execute(
            "UPDATE complaints SET status = %s, closure_reason = COALESCE(%s, closure_reason), updated_at = %s WHERE id = %s",
            (new_status, closure_reason, now_str, comp["id"]),
        )
        cursor.execute(
            "INSERT INTO complaint_updates (complaint_id, actor_user_id, previous_status, new_status, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (comp["id"], admin_id, prev_status, new_status, remarks, 0, now_str),
        )
        _record_audit(
            cursor,
            admin_id,
            "UPDATE_STATUS",
            "complaint",
            code,
            f"Changed {code} status {prev_status} -> {new_status}",
            {"previous_status": prev_status, "new_status": new_status, "reason": closure_reason},
        )
        notify_status_change(
            cursor,
            complaint_id=int(comp["id"]),
            tracking_code=code,
            reporter_user_id=comp.get("reporter_user_id"),
            route_number=comp.get("route_number") or "-",
            new_status=new_status,
        )
        return {"previous_status": prev_status, "new_status": new_status}

    res = run_in_transaction(_status_tx)
    comp_row = query_one("SELECT id FROM complaints WHERE tracking_code = %s LIMIT 1", (code,))
    if comp_row:
        sync_complaint_to_mongo(int(comp_row["id"]))
    return success_response(
        data={
            "tracking_code": code,
            "previous_status": res["previous_status"],
            "status": res["new_status"],
            "closure_reason": closure_reason,
            "updated_at": f"{now_str.replace(' ', 'T')}Z",
        },
        message="Complaint status updated by administrator.",
    )


@admin_bp.post("/complaints/<tracking_code>/notes")
@require_roles("admin")
def admin_add_internal_note(tracking_code: str):
    code = tracking_code.strip().upper()
    body = request.get_json(silent=True) or {}
    note = (body.get("note") or "").strip()
    if len(note) < 3:
        raise ValidationError("Internal note must be at least 3 characters.", details={"field": "note"})

    admin_id = int(g.current_actor["user_id"])
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

    def _note_tx(cursor):
        cursor.execute("SELECT id, status FROM complaints WHERE tracking_code = %s LIMIT 1", (code,))
        comp = cursor.fetchone()
        if not comp:
            raise NotFoundError(f"Complaint '{code}' was not found.")
        cur_status = comp.get("status") or "submitted"

        cursor.execute(
            "INSERT INTO complaint_updates (complaint_id, actor_user_id, previous_status, new_status, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (comp["id"], admin_id, cur_status, cur_status, note, 1, now_str),
        )
        note_id = int(cursor.lastrowid)
        _record_audit(
            cursor,
            admin_id,
            "INTERNAL_NOTE",
            "complaint",
            code,
            f"Added internal review note on {code}",
            {"note_id": note_id},
        )
        return note_id

    note_id = run_in_transaction(_note_tx)
    comp_row = query_one("SELECT id FROM complaints WHERE tracking_code = %s LIMIT 1", (code,))
    if comp_row:
        sync_complaint_to_mongo(int(comp_row["id"]))
    return success_response(
        data={
            "id": note_id,
            "tracking_code": code,
            "remarks": note,
            "is_internal": True,
            "created_at": f"{now_str.replace(' ', 'T')}Z",
        },
        message="Internal note saved.",
        status_code=201,
    )


@admin_bp.get("/officers")
@require_roles("admin")
def list_officers_and_assignments():
    users = query_all("SELECT id, full_name, email, phone, role, depot_code, is_active FROM users")
    officers_raw = [u for u in users if u.get("role") == "officer"]
    complaints = query_all(
        "SELECT id, tracking_code, route_number, district, status, assigned_officer_id, assigned_at, updated_at "
        "FROM complaints WHERE tracking_code IS NOT NULL ORDER BY updated_at DESC"
    )

    counts_by_officer = defaultdict(int)
    assignments = []
    officer_map = {int(o["id"]): o for o in officers_raw}

    for c in complaints:
        oid = c.get("assigned_officer_id")
        if oid is not None and int(oid) in officer_map:
            counts_by_officer[int(oid)] += 1
            off = officer_map[int(oid)]
            assignments.append(
                {
                    "officer_id": int(oid),
                    "officer_identifier": _format_officer_identifier(off),
                    "officer_name": off.get("full_name"),
                    "tracking_code": c["tracking_code"],
                    "route_number": c.get("route_number"),
                    "district": c.get("district"),
                    "assigned_at": _iso_utc(c.get("assigned_at") or c.get("updated_at")),
                    "status": c.get("status"),
                }
            )

    officers = [
        {
            "id": int(o["id"]),
            "officer_identifier": _format_officer_identifier(o),
            "full_name": o.get("full_name"),
            "depot_code": o.get("depot_code"),
            "email": o.get("email"),
            "phone": o.get("phone"),
            "is_active": bool(o.get("is_active")),
            "assigned_count": counts_by_officer[int(o["id"])],
        }
        for o in officers_raw
    ]

    return success_response(
        data={"officers": officers, "assignments": assignments},
        message="Authorized officers and active assignments retrieved.",
    )


@admin_bp.get("/evidence")
@require_roles("admin")
def list_admin_evidence():
    evidence_rows = query_all(
        "SELECT id, complaint_id, file_name, file_type, media_kind, file_size_bytes, scan_status, storage_path, uploaded_at "
        "FROM complaint_evidence ORDER BY uploaded_at DESC LIMIT 100"
    )
    complaints = query_all(
        "SELECT id, tracking_code, route_number, district, status FROM complaints WHERE tracking_code IS NOT NULL"
    )
    comp_map = {int(c["id"]): c for c in complaints}

    items = []
    for ev in evidence_rows:
        comp = comp_map.get(int(ev["complaint_id"]), {})
        if not comp:
            continue
        items.append(
            {
                "id": int(ev["id"]),
                "complaint_id": int(ev["complaint_id"]),
                "tracking_code": comp.get("tracking_code"),
                "route_number": comp.get("route_number"),
                "district": comp.get("district"),
                "complaint_status": comp.get("status"),
                "file_name": ev.get("file_name"),
                "file_type": ev.get("file_type"),
                "media_kind": ev.get("media_kind"),
                "file_size_bytes": int(ev.get("file_size_bytes") or 0),
                "scan_status": ev.get("scan_status") or "clean",
                "has_file": bool(ev.get("storage_path")),
                "uploaded_at": _iso_utc(ev.get("uploaded_at")),
            }
        )

    return success_response(data={"evidence": items}, message="Evidence review queue loaded.")


@admin_bp.get("/districts")
@require_roles("admin")
def list_admin_districts():
    complaints = query_all("SELECT district, status FROM complaints WHERE tracking_code IS NOT NULL")
    stops = query_all("SELECT id, district FROM mapped_bus_stops")

    stats = defaultdict(lambda: {"total_complaints": 0, "resolved_count": 0, "mapped_stops": 0})
    for d in TAMIL_NADU_DISTRICTS:
        _ = stats[d]
    for c in complaints:
        dist = (c.get("district") or "").strip() or "Unspecified"
        stats[dist]["total_complaints"] += 1
        if (c.get("status") or "").lower() in {"resolved", "closed"}:
            stats[dist]["resolved_count"] += 1
    for s in stops:
        dist = (s.get("district") or "").strip() or "Unspecified"
        stats[dist]["mapped_stops"] += 1

    rows = [
        {
            "district": k,
            "total_complaints": v["total_complaints"],
            "resolved_count": v["resolved_count"],
            "mapped_stops": v["mapped_stops"],
        }
        for k, v in sorted(stats.items(), key=lambda kv: (-kv[1]["total_complaints"], kv[0]))
    ]
    return success_response(data={"districts": rows}, message="District metrics retrieved.")


@admin_bp.get("/audit-logs")
@require_roles("admin")
def list_audit_logs():
    action_filter = (request.args.get("action_type") or "").strip().upper()
    rows = query_all(
        "SELECT al.id, al.actor_user_id, al.action_type, al.target_type, al.target_id, al.summary, "
        "al.details_json, al.ip_address, al.created_at, u.full_name AS actor_name, u.role AS actor_role "
        "FROM admin_audit_logs al "
        "LEFT JOIN users u ON u.id = al.actor_user_id "
        "ORDER BY al.created_at DESC, al.id DESC LIMIT 100"
    )
    out = []
    for row in rows:
        if action_filter and (row.get("action_type") or "").upper() != action_filter:
            continue
        item = dict(row)
        item["created_at"] = _iso_utc(item.get("created_at"))
        out.append(item)

    return success_response(data={"audit_logs": out}, message="Admin audit logs retrieved.", meta={"count": len(out)})


@admin_bp.get("/settings")
@require_roles("admin")
def get_admin_settings():
    return success_response(data={"settings": _get_settings_map()}, message="Portal settings retrieved.")


@admin_bp.put("/settings")
@require_roles("admin")
def update_admin_settings():
    body = request.get_json(silent=True) or {}
    try:
        sla_days = int(body.get("sla_overdue_days", DEFAULT_SETTINGS["sla_overdue_days"]))
        max_ev = int(body.get("max_evidence_files", DEFAULT_SETTINGS["max_evidence_files"]))
    except (TypeError, ValueError) as exc:
        raise ValidationError("SLA days and max evidence files must be numbers.") from exc

    if not (1 <= sla_days <= 90):
        raise ValidationError("SLA overdue days must be between 1 and 90.", details={"field": "sla_overdue_days"})
    if not (1 <= max_ev <= 10):
        raise ValidationError("Max evidence files must be between 1 and 10.", details={"field": "max_evidence_files"})

    updates = {
        "sla_overdue_days": str(sla_days),
        "max_evidence_files": str(max_ev),
        "require_rejection_reason": "1" if body.get("require_rejection_reason", True) in (True, 1, "1", "true") else "0",
        "allow_anonymous_complaints": "1" if body.get("allow_anonymous_complaints", True) in (True, 1, "1", "true") else "0",
    }
    if "recurrence_similarity_threshold" in body:
        try:
            sim_th = round(float(body["recurrence_similarity_threshold"]), 2)
        except (TypeError, ValueError) as exc:
            raise ValidationError("Similarity threshold must be a decimal between 0.20 and 0.95.") from exc
        if not (0.20 <= sim_th <= 0.95):
            raise ValidationError("Similarity threshold must be between 0.20 and 0.95.")
        updates["recurrence_similarity_threshold"] = str(sim_th)
    if "recurrence_window_days" in body:
        try:
            win_days = int(body["recurrence_window_days"])
        except (TypeError, ValueError) as exc:
            raise ValidationError("Recurrence window days must be an integer between 1 and 90.") from exc
        if not (1 <= win_days <= 90):
            raise ValidationError("Recurrence window days must be between 1 and 90.")
        updates["recurrence_window_days"] = str(win_days)
    admin_id = int(g.current_actor["user_id"])

    def _save_settings(cursor):
        for key, val in updates.items():
            cursor.execute(
                "INSERT INTO admin_settings (setting_key, setting_value, updated_by) VALUES (%s, %s, %s) "
                "ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)",
                (key, val, admin_id),
            )
        _record_audit(
            cursor,
            admin_id,
            "UPDATE_SETTINGS",
            "settings",
            "portal_config",
            "Updated portal governance settings",
            updates,
        )

    run_in_transaction(_save_settings)
    return success_response(data={"settings": updates}, message="Portal settings saved.")


@admin_bp.get("/users")
@require_roles("admin")
def list_users():
    rows = query_all(
        "SELECT id, full_name, email, phone, role, depot_code, preferred_language, is_active, created_at, last_login_at "
        "FROM users ORDER BY FIELD(role, 'admin', 'officer', 'citizen'), created_at DESC LIMIT 100"
    )
    for row in rows:
        row["is_active"] = bool(row.get("is_active"))
        row["created_at"] = _iso_utc(row.get("created_at"))
        row["last_login_at"] = _iso_utc(row.get("last_login_at"))

    return success_response(data={"users": rows}, message="Users retrieved.", meta={"count": len(rows)})


@admin_bp.post("/users")
@require_roles("admin")
def create_privileged_or_standard_user():
    body = request.get_json(silent=True) or {}
    full_name = (body.get("full_name") or "").strip()
    raw_phone = (body.get("phone") or "").strip()
    phone = normalize_phone(raw_phone) if raw_phone else None
    email = (body.get("email") or "").strip().lower() or None
    password = body.get("password") or ""
    role = (body.get("role") or "officer").strip().lower()
    depot_code = (body.get("depot_code") or "").strip() or None
    preferred_language = (body.get("preferred_language") or "en").strip().lower()

    errors = []
    if len(full_name) < 2:
        errors.append({"field": "full_name", "message": "Full name must be at least 2 characters."})
    if not phone and not email:
        errors.append({"field": "email", "message": "At least an email or mobile number is required."})
    if phone and not is_valid_phone(phone):
        errors.append({"field": "phone", "message": "Invalid mobile number format."})
    if email and not is_valid_email(email):
        errors.append({"field": "email", "message": "Invalid email address."})
    if role not in VALID_ROLES:
        errors.append({"field": "role", "message": "Role must be citizen, officer, or admin."})
    if preferred_language not in {"en", "ta"}:
        errors.append({"field": "preferred_language", "message": "Preferred language must be en or ta."})
    errors.extend(validate_password_strength(password))
    if errors:
        raise ValidationError("User creation validation failed.", details=errors)

    if email and query_one("SELECT id FROM users WHERE email = %s LIMIT 1", (email,)):
        raise ConflictError("Email is already registered.", details={"field": "email"})
    if phone and query_one("SELECT id FROM users WHERE phone = %s LIMIT 1", (phone,)):
        raise ConflictError("Mobile number is already registered.", details={"field": "phone"})

    pw_hash = hash_password(password)
    user_id = execute_write(
        "INSERT INTO users (full_name, email, phone, password_hash, role, depot_code, preferred_language, privacy_consent, privacy_consent_at) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, 1, UTC_TIMESTAMP)",
        (full_name, email, phone, pw_hash, role, depot_code, preferred_language),
    )
    _record_audit(
        None,
        int(g.current_actor["user_id"]),
        "CREATE_USER",
        "user",
        str(user_id),
        f"Created {role} account for {full_name}",
        {"role": role, "depot_code": depot_code},
    )

    return success_response(
        data={
            "user": {
                "id": user_id,
                "full_name": full_name,
                "email": email,
                "phone": phone,
                "role": role,
                "depot_code": depot_code,
                "preferred_language": preferred_language,
                "is_active": True,
            }
        },
        message="User account created by administrator.",
        status_code=201,
    )


@admin_bp.patch("/users/<int:user_id>/role")
@require_roles("admin")
def update_user_role(user_id: int):
    body = request.get_json(silent=True) or {}
    role = (body.get("role") or "").strip().lower()
    depot_code = body.get("depot_code")
    is_active = body.get("is_active")

    if role not in VALID_ROLES:
        raise ValidationError("Role must be citizen, officer, or admin.", details={"field": "role"})

    existing = query_one("SELECT id, role FROM users WHERE id = %s LIMIT 1", (user_id,))
    if not existing:
        raise NotFoundError("User not found.")

    active_flag = 1 if (True if is_active is None else bool(is_active)) else 0
    execute_write(
        "UPDATE users SET role = %s, depot_code = COALESCE(%s, depot_code), is_active = %s WHERE id = %s",
        (role, depot_code, active_flag, user_id),
    )
    _record_audit(
        None,
        int(g.current_actor["user_id"]),
        "UPDATE_USER_ROLE",
        "user",
        str(user_id),
        f"Updated user #{user_id} role {existing.get('role')} -> {role}",
        {"previous_role": existing.get("role"), "new_role": role, "is_active": bool(active_flag)},
    )

    return success_response(
        data={"id": user_id, "role": role, "is_active": bool(active_flag)},
        message="User role updated.",
    )


@admin_bp.get("/recurrence")
@require_roles("admin")
def get_recurrence_analysis():
    """Detect repeated routes, frequent bus stops, similar descriptions, and unusual patterns for admin review."""
    settings_map = _get_settings_map()
    try:
        default_threshold = float(settings_map.get("recurrence_similarity_threshold", "0.55"))
    except (TypeError, ValueError):
        default_threshold = 0.55
    try:
        default_window = int(settings_map.get("recurrence_window_days", "14"))
    except (TypeError, ValueError):
        default_window = 14

    raw_threshold = request.args.get("threshold")
    raw_window = request.args.get("window_days")
    try:
        threshold = float(raw_threshold) if raw_threshold not in (None, "") else default_threshold
    except (TypeError, ValueError) as exc:
        raise ValidationError("Invalid similarity threshold parameter.", details={"field": "threshold"}) from exc
    try:
        window_days = int(raw_window) if raw_window not in (None, "") else default_window
    except (TypeError, ValueError) as exc:
        raise ValidationError("Invalid time window parameter.", details={"field": "window_days"}) from exc

    if not (0.20 <= threshold <= 0.95):
        raise ValidationError("Similarity threshold must be between 0.20 and 0.95.", details={"field": "threshold"})
    if not (1 <= window_days <= 90):
        raise ValidationError("Time window must be between 1 and 90 days.", details={"field": "window_days"})

    complaint_rows = query_all(
        "SELECT id, tracking_code, route_number, district, town_area, boarding_stop, "
        "category, status, priority, incident_time, description, created_at "
        "FROM complaints WHERE tracking_code IS NOT NULL ORDER BY created_at DESC LIMIT 300"
    )
    review_rows = query_all(
        "SELECT rr.cluster_key, rr.cluster_type, rr.complaint_codes_json, rr.decision, "
        "rr.review_notes, rr.reviewer_user_id, rr.reviewed_at, u.full_name AS reviewer_name "
        "FROM complaint_recurrence_reviews rr "
        "LEFT JOIN users u ON u.id = rr.reviewer_user_id"
    )
    reviews_by_key = {r["cluster_key"]: r for r in review_rows if r.get("cluster_key")}

    analysis = detect_repeated_complaints(
        complaint_rows,
        reviews_by_key=reviews_by_key,
        similarity_threshold=threshold,
        window_days=window_days,
    )
    return success_response(data=analysis, message="Repeated complaint pattern analysis completed.")


@admin_bp.post("/recurrence/review")
@require_roles("admin")
def review_recurrence_cluster():
    """Allow authorized admin to confirm related complaints, separate unrelated ones, and record review notes."""
    body = request.get_json(silent=True) or {}
    cluster_key = (body.get("cluster_key") or "").strip()[:128]
    cluster_type = (body.get("cluster_type") or "similarity").strip()[:32]
    decision = (body.get("decision") or "").strip().lower()
    review_notes = (body.get("review_notes") or "").strip()[:1000]
    complaint_codes = body.get("complaint_codes") or []

    if not cluster_key:
        raise ValidationError("cluster_key is required.", details={"field": "cluster_key"})
    if decision not in {"confirmed_related", "separated_unrelated"}:
        raise ValidationError(
            "Decision must be 'confirmed_related' or 'separated_unrelated'.",
            details={"field": "decision"},
        )
    if not isinstance(complaint_codes, list):
        raise ValidationError("complaint_codes must be a list.", details={"field": "complaint_codes"})

    clean_codes = sorted({str(c).strip().upper() for c in complaint_codes if str(c).strip()})
    codes_json = json.dumps(clean_codes, ensure_ascii=False)
    admin_id = int(g.current_actor["user_id"])
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

    def _save_review(cursor):
        cursor.execute(
            "INSERT INTO complaint_recurrence_reviews "
            "(cluster_key, cluster_type, complaint_codes_json, decision, review_notes, reviewer_user_id, reviewed_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s) "
            "ON DUPLICATE KEY UPDATE "
            "cluster_type = VALUES(cluster_type), complaint_codes_json = VALUES(complaint_codes_json), "
            "decision = VALUES(decision), review_notes = VALUES(review_notes), "
            "reviewer_user_id = VALUES(reviewer_user_id), reviewed_at = VALUES(reviewed_at)",
            (cluster_key, cluster_type, codes_json, decision, review_notes, admin_id, now_str),
        )
        _record_audit(
            cursor,
            admin_id,
            "RECURRENCE_REVIEW_DECISION",
            "recurrence_cluster",
            cluster_key,
            f"Admin marked recurrence group {cluster_key} as {decision}",
            {
                "decision": decision,
                "cluster_type": cluster_type,
                "complaint_codes": clean_codes,
                "review_notes": review_notes,
            },
        )

    run_in_transaction(_save_review)
    return success_response(
        data={
            "cluster_key": cluster_key,
            "cluster_type": cluster_type,
            "complaint_codes": clean_codes,
            "decision": decision,
            "review_notes": review_notes,
            "reviewed_at": f"{now_str.replace(' ', 'T')}Z",
        },
        message="Recurrence group human review decision recorded.",
    )


@admin_bp.patch("/complaints/<tracking_code>/department")
@require_roles("admin")
def admin_assign_department(tracking_code: str):
    """Assign or re-route a complaint to its responsible Tamil Nadu transport department."""
    code = tracking_code.strip().upper()
    body = request.get_json(silent=True) or {}
    dept_code = (body.get("department_code") or "").strip().upper()
    bus_operator = (body.get("bus_operator") or "").strip() or None
    remarks = (body.get("remarks") or "").strip()

    dept = get_department_by_code(dept_code) if dept_code else None
    if not dept:
        raise ValidationError("Please select a valid transport department code.", details={"field": "department_code"})

    admin_id = int(g.current_actor["user_id"])
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

    def _dept_tx(cursor):
        cursor.execute(
            "SELECT id, tracking_code, status, reporter_user_id, route_number, district, town_area, boarding_stop, category "
            "FROM complaints WHERE tracking_code = %s LIMIT 1",
            (code,),
        )
        comp = cursor.fetchone()
        if not comp:
            raise NotFoundError(f"Complaint '{code}' was not found.")

        resolved = resolve_department_routing(
            bus_operator=bus_operator,
            route_number=comp.get("route_number"),
            district=comp.get("district"),
            town_area=comp.get("town_area"),
            boarding_stop=comp.get("boarding_stop"),
            category=comp.get("category"),
        )
        resolved["department_code"] = dept["department_code"]
        resolved["department_name"] = dept["department_name"]
        resolved["authority_office"] = (body.get("authority_office") or "").strip() or dept["authority_office"]

        upsert_complaint_routing(
            cursor,
            complaint_id=int(comp["id"]),
            tracking_code=code,
            bus_operator=bus_operator,
            route_number=comp.get("route_number"),
            district=comp.get("district"),
            town_area=comp.get("town_area"),
            boarding_stop=comp.get("boarding_stop"),
            category=comp.get("category"),
            department_override=resolved,
        )
        note_text = remarks or f"Assigned to department {resolved['department_name']} ({resolved['department_code']})."
        cursor.execute(
            "INSERT INTO complaint_updates (complaint_id, actor_user_id, previous_status, new_status, entry_kind, remarks, is_internal, created_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (comp["id"], admin_id, comp["status"], comp["status"], "department_routing", note_text, 0, now_str),
        )
        _record_audit(
            cursor,
            admin_id,
            "ADMIN_ASSIGN_DEPARTMENT",
            "complaint",
            code,
            f"Admin assigned {code} to {resolved['department_code']}",
            {"department_code": resolved["department_code"], "department_name": resolved["department_name"]},
        )
        notify_department_forwarded(
            cursor,
            complaint_id=int(comp["id"]),
            tracking_code=code,
            reporter_user_id=comp.get("reporter_user_id"),
            department_name=resolved["department_name"],
        )
        return comp["id"]

    cid = run_in_transaction(_dept_tx)
    sync_complaint_to_mongo(int(cid))
    return success_response(
        data={"tracking_code": code, "department_routing": get_routing_for_complaint(int(cid))},
        message="Complaint assigned to transport department.",
    )


@admin_bp.post("/escalate-overdue")
@require_roles("admin")
def admin_escalate_overdue():
    """Escalate overdue complaints (or a single specified tracking code) past SLA threshold to urgent review."""
    body = request.get_json(silent=True) or {}
    target_code = (body.get("tracking_code") or "").strip().upper()
    reason = (body.get("reason") or "").strip() or "Overdue grievance SLA breached; escalated for urgent action."

    settings_map = _get_settings_map()
    sla_days = _get_sla_days(settings_map)
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    now_str = now_utc.strftime("%Y-%m-%d %H:%M:%S")
    admin_id = int(g.current_actor["user_id"])

    rows = query_all(
        "SELECT id, tracking_code, reporter_user_id, assigned_officer_id, route_number, district, town_area, boarding_stop, category, status, created_at "
        "FROM complaints WHERE tracking_code IS NOT NULL"
    )
    candidates = []
    for r in rows:
        if target_code:
            if r["tracking_code"] == target_code and r.get("status") not in {"resolved", "closed", "rejected"}:
                candidates.append(r)
        elif r.get("status") != "urgent" and _is_overdue(r, now_utc, sla_days):
            candidates.append(r)

    if target_code and not candidates:
        raise NotFoundError(f"Open complaint '{target_code}' not found for escalation.")

    escalated_codes = []
    if candidates:
        def _esc_tx(cursor):
            for c in candidates:
                prev_status = c.get("status") or "submitted"
                upsert_complaint_routing(
                    cursor,
                    complaint_id=int(c["id"]),
                    tracking_code=c["tracking_code"],
                    route_number=c.get("route_number"),
                    district=c.get("district"),
                    town_area=c.get("town_area"),
                    boarding_stop=c.get("boarding_stop"),
                    category=c.get("category"),
                )
                cursor.execute(
                    "UPDATE complaints SET status = 'urgent', priority = 'high', updated_at = %s WHERE id = %s",
                    (now_str, c["id"]),
                )
                cursor.execute(
                    "UPDATE complaint_department_routing SET escalated_at = %s, escalation_reason = %s, escalated_by = %s, updated_at = %s WHERE complaint_id = %s",
                    (now_str, reason[:500], admin_id, now_str, c["id"]),
                )
                cursor.execute(
                    "INSERT INTO complaint_updates (complaint_id, actor_user_id, previous_status, new_status, entry_kind, remarks, is_internal, created_at) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                    (c["id"], admin_id, prev_status, "urgent", "escalation", f"Escalated overdue complaint: {reason}", 0, now_str),
                )
                _record_audit(
                    cursor,
                    admin_id,
                    "ESCALATE_OVERDUE",
                    "complaint",
                    c["tracking_code"],
                    f"Escalated overdue complaint {c['tracking_code']} ({prev_status} -> urgent)",
                    {"sla_days": sla_days, "reason": reason},
                )
                notify_complaint_escalated(
                    cursor,
                    complaint_id=int(c["id"]),
                    tracking_code=c["tracking_code"],
                    reporter_user_id=c.get("reporter_user_id"),
                    assigned_officer_id=c.get("assigned_officer_id"),
                    reason=reason,
                )
                escalated_codes.append(c["tracking_code"])

        run_in_transaction(_esc_tx)
        for c in candidates:
            sync_complaint_to_mongo(int(c["id"]))

    return success_response(
        data={"escalated_count": len(escalated_codes), "escalated_codes": escalated_codes, "sla_days": sla_days},
        message=f"Escalated {len(escalated_codes)} overdue complaint(s)." if escalated_codes else "No open overdue complaints exceeded SLA.",
    )


@admin_bp.get("/reports/summary")
@require_roles("admin")
def admin_generate_summary_report():
    """Generate comprehensive grievance management report across districts, departments, statuses, and SLA."""
    rows = query_all(
        "SELECT id, tracking_code, category, route_number, district, boarding_stop, status, priority, created_at, updated_at, action_taken_summary "
        "FROM complaints WHERE tracking_code IS NOT NULL ORDER BY created_at DESC"
    )
    settings_map = _get_settings_map()
    sla_days = _get_sla_days(settings_map)
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)

    by_department = defaultdict(int)
    by_district = defaultdict(int)
    by_status = defaultdict(int)
    overdue_count = 0
    external_confirmed_count = 0
    enriched_rows = []

    for r in rows:
        routing = get_routing_for_complaint(int(r["id"]), complaint_row=r)
        dept_name = routing.get("department_name") or "Unassigned Department"
        by_department[dept_name] += 1
        by_district[(r.get("district") or "Unspecified").strip()] += 1
        by_status[(r.get("status") or "submitted").strip()] += 1
        overdue = _is_overdue(r, now_utc, sla_days)
        if overdue:
            overdue_count += 1
        if routing.get("external_submission_confirmed"):
            external_confirmed_count += 1
        enriched_rows.append({**r, "routing": routing, "is_overdue": overdue})

    fmt = (request.args.get("format") or "json").strip().lower()
    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "Tracking Code",
            "District",
            "Route Number",
            "Bus Stop",
            "Category",
            "Status",
            "Priority",
            "Overdue",
            "Assigned Department",
            "External Submission Confirmed",
            "External Reference",
            "Action Taken",
            "Submitted At",
        ])
        for item in enriched_rows:
            rt = item["routing"]
            writer.writerow([
                item["tracking_code"],
                item.get("district") or "",
                item.get("route_number") or "",
                item.get("boarding_stop") or "",
                item.get("category") or "",
                item.get("status") or "",
                item.get("priority") or "",
                "Yes" if item["is_overdue"] else "No",
                rt.get("department_name") or "",
                "Yes" if rt.get("external_submission_confirmed") else "No",
                rt.get("external_reference_number") or "",
                item.get("action_taken_summary") or "",
                _iso_utc(item.get("created_at")) or "",
            ])
        return Response(
            buf.getvalue(),
            status=200,
            mimetype="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="government-grievance-report.csv"'},
        )

    return success_response(
        data={
            "generated_at": f"{now_utc.strftime('%Y-%m-%dT%H:%M:%S')}Z",
            "total_complaints": len(rows),
            "overdue_count": overdue_count,
            "external_confirmed_count": external_confirmed_count,
            "sla_days": sla_days,
            "by_department": [{"department_name": k, "count": v} for k, v in sorted(by_department.items(), key=lambda x: -x[1])],
            "by_district": [{"district": k, "count": v} for k, v in sorted(by_district.items(), key=lambda x: -x[1])],
            "by_status": dict(by_status),
        },
        message="Comprehensive government grievance report generated.",
    )
