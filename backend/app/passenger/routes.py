"""Passenger dashboard blueprint (strictly scoped to authenticated user)."""

from flask import Blueprint, g, request
from app.auth.security import is_valid_email
from app.common.audit import record_audit_log
from app.common.decorators import require_auth
from app.common.responses import success_response
from app.database import execute_write, query_all, query_one
from app.errors import AuthorizationError, ConflictError, NotFoundError, ValidationError

passenger_bp = Blueprint("passenger", __name__, url_prefix="/api/v1/passenger")


def _iso_dt(value):
    return value.isoformat() if hasattr(value, "isoformat") else value


def _serialize_complaint_row(row: dict) -> dict:
    out = dict(row)
    for field in ("incident_time", "created_at", "updated_at"):
        if out.get(field) is not None:
            out[field] = _iso_dt(out[field])
    for coord in ("latitude", "longitude"):
        if out.get(coord) is not None:
            out[coord] = float(out[coord])
    return out


@passenger_bp.get("/overview")
@require_auth
def get_passenger_overview():
    user_id = g.current_actor["user_id"]

    counts = query_one(
        "SELECT "
        "COUNT(*) AS total_complaints, "
        "SUM(CASE WHEN status IN ('submitted', 'received') THEN 1 ELSE 0 END) AS submitted_count, "
        "SUM(CASE WHEN status = 'under_review' THEN 1 ELSE 0 END) AS under_review_count, "
        "SUM(CASE WHEN status IN ('assigned', 'investigation', 'action_taken') THEN 1 ELSE 0 END) AS investigation_count, "
        "SUM(CASE WHEN status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved_count "
        "FROM complaints WHERE reporter_user_id = %s",
        (user_id,),
    ) or {}

    recent_rows = query_all(
        "SELECT id, tracking_code, route_number, district, bus_registration, boarding_stop, "
        "incident_time, category, priority, status, updated_at, created_at "
        "FROM complaints WHERE reporter_user_id = %s "
        "ORDER BY updated_at DESC, created_at DESC LIMIT 8",
        (user_id,),
    )

    return success_response(
        data={
            "stats": {
                "total_complaints": int(counts.get("total_complaints") or 0),
                "submitted_count": int(counts.get("submitted_count") or 0),
                "under_review_count": int(counts.get("under_review_count") or 0),
                "investigation_count": int(counts.get("investigation_count") or 0),
                "resolved_count": int(counts.get("resolved_count") or 0),
            },
            "recent_complaints": [_serialize_complaint_row(r) for r in recent_rows],
        },
        message="Passenger dashboard overview loaded.",
    )


@passenger_bp.get("/complaints")
@require_auth
def list_my_complaints():
    user_id = g.current_actor["user_id"]
    status_filter = (request.args.get("status") or "").strip()
    category_filter = (request.args.get("category") or "").strip()
    search_q = (request.args.get("q") or "").strip()

    sql = (
        "SELECT id, tracking_code, route_number, district, bus_registration, boarding_stop, "
        "incident_time, category, priority, status, language_code, is_anonymous, updated_at, created_at "
        "FROM complaints WHERE reporter_user_id = %s"
    )
    params = [user_id]

    if status_filter:
        if status_filter == "investigation":
            sql += " AND status IN ('assigned', 'investigation', 'action_taken')"
        else:
            sql += " AND status = %s"
            params.append(status_filter)
    if category_filter:
        sql += " AND category = %s"
        params.append(category_filter)
    if search_q:
        like_val = f"%{search_q}%"
        sql += " AND (tracking_code LIKE %s OR route_number LIKE %s OR district LIKE %s OR boarding_stop LIKE %s)"
        params.extend([like_val, like_val, like_val, like_val])

    sql += " ORDER BY updated_at DESC, created_at DESC LIMIT 100"
    rows = query_all(sql, params)
    serialized = [_serialize_complaint_row(r) for r in rows]

    return success_response(
        data={"complaints": serialized},
        message="Passenger complaints retrieved.",
        meta={"count": len(serialized)},
    )


@passenger_bp.get("/complaints/<tracking_code>")
@require_auth
def get_my_complaint_details(tracking_code: str):
    user_id = g.current_actor["user_id"]
    code = tracking_code.strip().upper()

    complaint = query_one(
        "SELECT id, tracking_code, reporter_user_id, assigned_officer_id, bus_registration, "
        "route_number, district, town_area, boarding_stop, latitude, longitude, location_source, "
        "incident_time, category, priority, status, language_code, description, is_anonymous, "
        "created_at, updated_at "
        "FROM complaints WHERE tracking_code = %s LIMIT 1",
        (code,),
    )
    if not complaint:
        raise NotFoundError(f"Complaint '{code}' was not found.")

    # Strict ownership check: a passenger may only view their own complaints
    if complaint.get("reporter_user_id") != user_id:
        raise AuthorizationError("You are only authorized to view your own complaints.")

    evidence_rows = query_all(
        "SELECT id, file_name, file_type, media_kind, file_size_bytes, scan_status, storage_path, notes, uploaded_at "
        "FROM complaint_evidence WHERE complaint_id = %s ORDER BY uploaded_at ASC",
        (complaint["id"],),
    )
    for ev in evidence_rows:
        ev["has_file"] = bool(ev.pop("storage_path", None))
        if ev.get("uploaded_at") is not None:
            ev["uploaded_at"] = _iso_dt(ev["uploaded_at"])

    timeline_rows = query_all(
        "SELECT cu.id, cu.previous_status, cu.new_status, cu.remarks, cu.created_at, "
        "u.full_name AS actor_name, u.role AS actor_role, u.depot_code AS actor_depot "
        "FROM complaint_updates cu "
        "LEFT JOIN users u ON u.id = cu.actor_user_id "
        "WHERE cu.complaint_id = %s AND (cu.is_internal = 0 OR cu.is_internal IS NULL) "
        "ORDER BY cu.created_at ASC",
        (complaint["id"],),
    )
    for item in timeline_rows:
        if item.get("created_at") is not None:
            item["created_at"] = _iso_dt(item["created_at"])

    complaint_data = _serialize_complaint_row(complaint)
    complaint_data.pop("reporter_user_id", None)

    voice_rows = query_all(
        "SELECT id, language_code, transcript_text, duration_seconds, created_at "
        "FROM voice_transcripts WHERE complaint_id = %s ORDER BY id ASC",
        (complaint["id"],),
    )
    for vr in voice_rows:
        if vr.get("created_at") is not None:
            vr["created_at"] = _iso_dt(vr["created_at"])

    return success_response(
        data={
            "complaint": complaint_data,
            "evidence": evidence_rows,
            "timeline": timeline_rows,
            "voice_transcripts": voice_rows,
        },
        message="Complaint details loaded.",
    )


@passenger_bp.get("/notifications")
@require_auth
def get_my_notifications():
    user_id = g.current_actor["user_id"]
    rows = query_all(
        "SELECT cu.id, c.tracking_code, c.route_number, c.district, cu.previous_status, "
        "cu.new_status, cu.remarks, cu.created_at, u.full_name AS actor_name, u.role AS actor_role "
        "FROM complaint_updates cu "
        "JOIN complaints c ON c.id = cu.complaint_id "
        "LEFT JOIN users u ON u.id = cu.actor_user_id "
        "WHERE c.reporter_user_id = %s AND (cu.is_internal = 0 OR cu.is_internal IS NULL) "
        "ORDER BY cu.created_at DESC LIMIT 30",
        (user_id,),
    )
    for r in rows:
        if r.get("created_at") is not None:
            r["created_at"] = _iso_dt(r["created_at"])

    return success_response(
        data={"notifications": rows},
        message="Passenger notifications loaded.",
        meta={"count": len(rows)},
    )


@passenger_bp.get("/profile")
@require_auth
def get_my_profile():
    user_id = g.current_actor["user_id"]
    user = query_one(
        "SELECT id, full_name, email, phone, role, preferred_language, phone_verified, privacy_consent, created_at, last_login_at "
        "FROM users WHERE id = %s LIMIT 1",
        (user_id,),
    )
    if not user:
        raise NotFoundError("User profile not found.")
    user = dict(user)
    user.pop("password_hash", None)
    user["phone_verified"] = bool(user.get("phone_verified"))
    user["privacy_consent"] = bool(user.get("privacy_consent"))
    for field in ("created_at", "last_login_at"):
        if user.get(field) is not None:
            user[field] = _iso_dt(user[field])

    return success_response(data={"profile": user}, message="Profile loaded.")


@passenger_bp.patch("/profile")
@require_auth
def update_my_profile():
    user_id = g.current_actor["user_id"]
    body = request.get_json(silent=True) or {}

    full_name = (body.get("full_name") or "").strip()
    email = (body.get("email") or "").strip().lower() or None
    preferred_language = (body.get("preferred_language") or "en").strip().lower()

    errors = []
    if len(full_name) < 2:
        errors.append({"field": "full_name", "message": "Full name must be at least 2 characters."})
    if email is not None and not is_valid_email(email):
        errors.append({"field": "email", "message": "Please enter a valid email address."})
    if preferred_language not in {"en", "ta"}:
        errors.append({"field": "preferred_language", "message": "Preferred language must be en or ta."})
    if errors:
        raise ValidationError("Profile validation failed.", details=errors)

    if email is not None:
        duplicate = query_one(
            "SELECT id FROM users WHERE email = %s AND id != %s LIMIT 1",
            (email, user_id),
        )
        if duplicate:
            raise ConflictError("This email address is already linked to another account.", details={"field": "email"})

    execute_write(
        "UPDATE users SET full_name = %s, email = %s, preferred_language = %s WHERE id = %s",
        (full_name, email, preferred_language, user_id),
    )

    updated = query_one(
        "SELECT id, full_name, email, phone, role, preferred_language, created_at, last_login_at "
        "FROM users WHERE id = %s LIMIT 1",
        (user_id,),
    )
    if updated:
        updated = dict(updated)
        updated.pop("password_hash", None)
    for field in ("created_at", "last_login_at"):
        if updated and updated.get(field) is not None:
            updated[field] = _iso_dt(updated[field])

    return success_response(data={"profile": updated}, message="Profile updated successfully.")


@passenger_bp.get("/privacy/export")
@require_auth
def export_my_personal_data():
    """Allow an authenticated passenger to export their stored personal and complaint records."""
    user_id = g.current_actor["user_id"]
    profile = query_one(
        "SELECT id, full_name, email, phone, role, preferred_language, privacy_consent, created_at, last_login_at "
        "FROM users WHERE id = %s LIMIT 1",
        (user_id,),
    )
    if not profile:
        raise NotFoundError("User account not found.")

    profile_out = dict(profile)
    profile_out.pop("password_hash", None)
    profile_out["privacy_consent"] = bool(profile_out.get("privacy_consent"))
    for field in ("created_at", "last_login_at"):
        if profile_out.get(field) is not None:
            profile_out[field] = _iso_dt(profile_out[field])

    complaints = query_all(
        "SELECT id, tracking_code, route_number, district, town_area, boarding_stop, "
        "location_source, incident_time, category, priority, status, language_code, is_anonymous, "
        "created_at, updated_at FROM complaints WHERE reporter_user_id = %s ORDER BY created_at DESC",
        (user_id,),
    )
    serialized_complaints = [_serialize_complaint_row(row) for row in complaints]

    prefs = query_one(
        "SELECT in_app_enabled, email_enabled, sms_enabled, status_updates_enabled, escalation_alerts_enabled "
        "FROM notification_preferences WHERE user_id = %s LIMIT 1",
        (user_id,),
    )

    record_audit_log(
        None,
        user_id,
        "USER_DATA_EXPORTED",
        "user",
        str(user_id),
        f"User #{user_id} exported their personal data summary",
        {"complaint_count": len(serialized_complaints)},
    )

    return success_response(
        data={
            "export": {
                "profile": profile_out,
                "notification_preferences": prefs,
                "complaints": serialized_complaints,
                "retention_policy": {
                    "active_cases": "Retained during active investigation and statutory follow-up.",
                    "resolved_cases_anonymization_days": 365,
                    "revoked_sessions_purge_days": 30,
                },
            }
        },
        message="Personal data export generated.",
    )


@passenger_bp.get("/privacy/deletion-request")
@require_auth
def list_my_deletion_requests():
    user_id = g.current_actor["user_id"]
    rows = query_all(
        "SELECT id, request_type, status, reason, reviewer_note, created_at, resolved_at "
        "FROM privacy_requests WHERE user_id = %s ORDER BY created_at DESC LIMIT 20",
        (user_id,),
    )
    for row in rows:
        for field in ("created_at", "resolved_at"):
            if row.get(field) is not None:
                row[field] = _iso_dt(row[field])
    return success_response(data={"requests": rows}, message="Privacy requests loaded.")


@passenger_bp.post("/privacy/deletion-request")
@require_auth
def request_account_deletion():
    """Submit a verified account/data deletion or anonymization request."""
    user_id = g.current_actor["user_id"]
    body = request.get_json(silent=True) or {}
    request_type = (body.get("request_type") or "account_deletion").strip().lower()
    reason = (body.get("reason") or "").strip()[:500] or None

    if request_type not in {"account_deletion", "anonymization"}:
        raise ValidationError(
            "Request type must be 'account_deletion' or 'anonymization'.",
            details={"field": "request_type"},
        )

    existing = query_one(
        "SELECT id FROM privacy_requests WHERE user_id = %s AND status = 'pending_review' LIMIT 1",
        (user_id,),
    )
    if existing:
        raise ConflictError(
            "A pending privacy deletion or anonymization request is already under review.",
            details={"request_id": existing.get("id")},
        )

    req_id = execute_write(
        "INSERT INTO privacy_requests (user_id, request_type, status, reason) VALUES (%s, %s, 'pending_review', %s)",
        (user_id, request_type, reason),
    )
    record_audit_log(
        None,
        user_id,
        "PRIVACY_DELETION_REQUESTED",
        "user",
        str(user_id),
        f"User #{user_id} submitted {request_type} request",
        {"request_id": req_id, "request_type": request_type},
    )

    return success_response(
        data={
            "request": {
                "id": req_id,
                "user_id": user_id,
                "request_type": request_type,
                "status": "pending_review",
                "reason": reason,
            }
        },
        message="Privacy deletion/anonymization request submitted for authorized review.",
        status_code=201,
    )
