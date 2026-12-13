"""Complaint registration, draft management, and public lookup blueprint."""

from datetime import datetime, timezone
import json
from pathlib import Path
from flask import Blueprint, current_app, g, request
from app.ai.service import classify_complaint_text, save_ai_prediction
from app.auth.security import auth_rate_limiter, is_valid_email, is_valid_phone, normalize_phone
from app.common.decorators import _extract_request_actor, require_auth
from app.common.responses import success_response
from app.complaints.id_generator import allocate_next_complaint_id
from app.database import execute_write, query_all, query_one, run_in_transaction
from app.errors import DatabaseError, NotFoundError, RateLimitError, ValidationError
from app.evidence.service import classify_media_kind, save_evidence_files, validate_evidence_files
from app.notifications.service import notify_complaint_submitted
from app.routing.service import (
    generate_receipt_confirm_token,
    get_routing_for_complaint,
    sync_complaint_to_mongo,
    upsert_complaint_routing,
)

complaints_bp = Blueprint("complaints", __name__, url_prefix="/api/v1/complaints")

VALID_CATEGORIES = {
    "bus_passed_without_stopping",
    "driver_failed_to_stop",
    "refused_travel",
    "bus_stop_negligence",
    "other_bus_issue",
    "free_bus_refusal",
    "seat_denial",
    "bus_skip",
    "harassment",
    "conductor_misconduct",
    "safety_lighting",
}


def _parse_complaint_request():
    if request.content_type and "multipart/form-data" in request.content_type.lower():
        raw_payload = request.form.get("payload")
        if raw_payload:
            try:
                body = json.loads(raw_payload)
            except json.JSONDecodeError as exc:
                raise ValidationError("Invalid JSON payload in multipart request.") from exc
        else:
            body = request.form.to_dict()
        uploaded_files = [f for f in request.files.getlist("evidence") if f and f.filename]
        return body, uploaded_files
    body = request.get_json(silent=True) or {}
    return body, []


def _parse_incident_datetime(body: dict) -> datetime:
    incident_date = (body.get("incident_date") or "").strip()
    incident_time_part = (body.get("incident_time_only") or "").strip()
    incident_iso = (body.get("incident_time") or "").strip()

    if incident_date and incident_time_part:
        combined = f"{incident_date} {incident_time_part}"
        for fmt in ("%Y-%m-%d %H:%M", "%Y-%m-%d %H:%M:%S"):
            try:
                return datetime.strptime(combined, fmt)
            except ValueError:
                continue
        raise ValidationError(
            "Invalid incident date or time format.",
            details=[{"field": "incident_date", "message": "Use valid YYYY-MM-DD and HH:MM values."}],
        )

    if incident_iso:
        try:
            return datetime.fromisoformat(incident_iso.replace("Z", "+00:00")).replace(tzinfo=None)
        except ValueError as exc:
            raise ValidationError(
                "Invalid incident_time ISO format.",
                details=[{"field": "incident_time", "message": "Invalid incident timestamp."}],
            ) from exc

    return datetime.utcnow()


@complaints_bp.get("")
def list_complaints():
    status_filter = request.args.get("status", "").strip()
    category_filter = request.args.get("category", "").strip()

    sql = (
        "SELECT id, tracking_code, bus_registration, route_number, district, town_area, boarding_stop, "
        "incident_time, category, priority, status, language_code, description, "
        "is_anonymous, created_at, updated_at "
        "FROM complaints WHERE tracking_code IS NOT NULL"
    )
    params = []
    if status_filter:
        sql += " AND status = %s"
        params.append(status_filter)
    if category_filter:
        sql += " AND category = %s"
        params.append(category_filter)
    sql += " ORDER BY created_at DESC LIMIT 50"

    try:
        rows = query_all(sql, params)
        for row in rows:
            row.pop("latitude", None)
            row.pop("longitude", None)
            for field in ("incident_time", "created_at", "updated_at"):
                if row.get(field):
                    row[field] = row[field].isoformat()
        return success_response(
            data={"complaints": rows, "source": "mysql"},
            message="Complaints fetched from MySQL.",
            meta={"count": len(rows)},
        )
    except DatabaseError as exc:
        raise exc


@complaints_bp.get("/stats")
def get_public_stats():
    """Return actual aggregate complaint counts from MySQL for public transparency."""
    totals = query_one(
        "SELECT "
        "COUNT(*) AS total_complaints, "
        "SUM(CASE WHEN status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved_count, "
        "SUM(CASE WHEN status IN ('submitted', 'received', 'under_review', 'assigned', 'investigation', 'action_taken') THEN 1 ELSE 0 END) AS active_count, "
        "SUM(CASE WHEN priority IN ('high', 'critical') OR status = 'urgent' THEN 1 ELSE 0 END) AS urgent_count, "
        "COUNT(DISTINCT route_number) AS routes_covered "
        "FROM complaints WHERE tracking_code IS NOT NULL"
    ) or {}

    by_category = query_all(
        "SELECT category, COUNT(*) AS count FROM complaints WHERE tracking_code IS NOT NULL "
        "GROUP BY category ORDER BY count DESC"
    )

    total_count = int(totals.get("total_complaints") or 0)
    return success_response(
        data={
            "has_data": total_count > 0,
            "total_complaints": total_count,
            "resolved_count": int(totals.get("resolved_count") or 0),
            "active_count": int(totals.get("active_count") or 0),
            "urgent_count": int(totals.get("urgent_count") or 0),
            "routes_covered": int(totals.get("routes_covered") or 0),
            "by_category": by_category,
            "source": "mysql",
        },
        message="Public complaint statistics retrieved from MySQL.",
    )


@complaints_bp.get("/draft")
@require_auth
def get_my_draft():
    user_id = g.current_actor["user_id"]
    row = query_one(
        "SELECT current_step, draft_json, updated_at FROM complaint_drafts WHERE user_id = %s LIMIT 1",
        (user_id,),
    )
    if not row:
        return success_response(data={"has_draft": False, "draft": None}, message="No saved draft.")

    try:
        draft_data = json.loads(row["draft_json"])
    except json.JSONDecodeError:
        draft_data = {}

    return success_response(
        data={
            "has_draft": True,
            "current_step": int(row.get("current_step") or 1),
            "draft": draft_data,
            "updated_at": row["updated_at"].isoformat() if row.get("updated_at") else None,
        },
        message="Saved draft retrieved.",
    )


@complaints_bp.put("/draft")
@require_auth
def save_my_draft():
    user_id = g.current_actor["user_id"]
    body = request.get_json(silent=True) or {}
    current_step = int(body.get("current_step") or 1)
    if current_step < 1 or current_step > 6:
        current_step = 1
    draft_payload = body.get("draft") or {}
    if not isinstance(draft_payload, dict):
        raise ValidationError("Draft payload must be an object.", details={"field": "draft"})

    serialized = json.dumps(draft_payload, ensure_ascii=False)
    existing = query_one("SELECT id FROM complaint_drafts WHERE user_id = %s LIMIT 1", (user_id,))
    if existing:
        execute_write(
            "UPDATE complaint_drafts SET current_step = %s, draft_json = %s WHERE user_id = %s",
            (current_step, serialized, user_id),
        )
    else:
        execute_write(
            "INSERT INTO complaint_drafts (user_id, current_step, draft_json) VALUES (%s, %s, %s)",
            (user_id, current_step, serialized),
        )

    return success_response(
        data={"saved": True, "current_step": current_step},
        message="Complaint draft saved.",
    )


@complaints_bp.delete("/draft")
@require_auth
def delete_my_draft():
    user_id = g.current_actor["user_id"]
    execute_write("DELETE FROM complaint_drafts WHERE user_id = %s", (user_id,))
    return success_response(data={"deleted": True}, message="Complaint draft cleared.")


@complaints_bp.get("/<tracking_code>")
@complaints_bp.get("/track/<tracking_code>")
def get_complaint_by_tracking(tracking_code: str):
    code = tracking_code.strip().upper()
    row = query_one(
        "SELECT c.id, c.tracking_code, c.reporter_user_id, c.assigned_officer_id, c.bus_registration, "
        "c.route_number, c.district, c.town_area, c.boarding_stop, c.incident_time, c.category, "
        "c.priority, c.status, c.language_code, c.description, c.investigation_findings, "
        "c.action_taken_summary, c.closure_reason, c.assigned_at, c.created_at, c.updated_at, "
        "u.full_name AS assigned_officer_name, u.depot_code AS assigned_officer_depot "
        "FROM complaints c LEFT JOIN users u ON u.id = c.assigned_officer_id "
        "WHERE c.tracking_code = %s LIMIT 1",
        (code,),
    )
    if not row:
        raise NotFoundError(f"No complaint found for tracking code '{tracking_code}'.")

    actor = _extract_request_actor()
    reporter_uid = row.get("reporter_user_id")
    assigned_uid = row.get("assigned_officer_id")
    is_authorized = actor is not None and (
        actor["role"] == "admin"
        or (actor["role"] == "officer" and assigned_uid is not None and int(assigned_uid) == int(actor["user_id"]))
        or (reporter_uid is not None and int(reporter_uid) == int(actor["user_id"]))
    )

    update_rows = query_all(
        "SELECT cu.id, cu.previous_status, cu.new_status, cu.remarks, cu.created_at, "
        "u.full_name AS actor_name, u.role AS actor_role, u.depot_code AS actor_depot "
        "FROM complaint_updates cu "
        "LEFT JOIN users u ON u.id = cu.actor_user_id "
        "WHERE cu.complaint_id = %s AND (cu.is_internal = 0 OR cu.is_internal IS NULL) "
        "ORDER BY cu.created_at ASC, cu.id ASC",
        (row["id"],),
    )

    timeline = []
    for item in update_rows:
        entry = {
            "id": item.get("id"),
            "previous_status": item.get("previous_status"),
            "new_status": item.get("new_status"),
            "remarks": item.get("remarks"),
            "created_at": _iso_utc(item.get("created_at")),
        }
        if is_authorized:
            entry["actor_name"] = item.get("actor_name")
            entry["actor_role"] = item.get("actor_role")
            entry["actor_depot"] = item.get("actor_depot")
        timeline.append(entry)

    latest_remark = timeline[-1]["remarks"] if timeline else None
    rejection_remark = (
        next((item["remarks"] for item in reversed(timeline) if item.get("new_status") == "rejected"), latest_remark)
        if row.get("status") == "rejected"
        else None
    )
    routing_data = get_routing_for_complaint(int(row["id"]), complaint_row=row)
    has_officer = row.get("assigned_officer_id") is not None
    officer_status = (
        f"Assigned ({row.get('assigned_officer_name') or 'Depot Officer'}"
        f"{' - ' + row.get('assigned_officer_depot') if row.get('assigned_officer_depot') else ''})"
        if (has_officer and is_authorized)
        else ("Assigned to Depot Officer" if has_officer else "Awaiting Officer Assignment")
    )
    public_payload = {
        "tracking_code": row["tracking_code"],
        "complaint_id": row["tracking_code"],
        "category": row.get("category"),
        "route_number": row.get("route_number"),
        "district": row.get("district"),
        "incident_time": row["incident_time"].isoformat() if hasattr(row.get("incident_time"), "isoformat") else row.get("incident_time"),
        "created_at": _iso_utc(row.get("created_at")),
        "updated_at": _iso_utc(row.get("updated_at") or row.get("created_at")),
        "status": row.get("status"),
        "priority": row.get("priority"),
        "department_assigned": routing_data.get("department_name"),
        "department_code": routing_data.get("department_code"),
        "authority_office": routing_data.get("authority_office"),
        "bus_operator": routing_data.get("bus_operator"),
        "department_routing": routing_data,
        "officer_assigned": has_officer,
        "officer_assignment_status": officer_status,
        "investigation_progress": (
            row.get("investigation_findings")
            if (is_authorized and row.get("investigation_findings"))
            else ("Investigation updates logged" if row.get("investigation_findings") else "Pending investigation")
        ),
        "action_taken": row.get("action_taken_summary") or "Pending verified action",
        "resolution_remarks": row.get("closure_reason") or rejection_remark or latest_remark,
        "public_remarks": rejection_remark or latest_remark,
        "rejection_reason": rejection_remark,
        "access_scope": "authorized_full" if is_authorized else "public_limited",
    }

    if is_authorized:
        public_payload["bus_registration"] = row.get("bus_registration")
        public_payload["town_area"] = row.get("town_area")
        public_payload["boarding_stop"] = row.get("boarding_stop")
        public_payload["language_code"] = row.get("language_code")
        public_payload["description"] = row.get("description")

    return success_response(
        data={
            "complaint": public_payload,
            "timeline": timeline,
            "access_scope": public_payload["access_scope"],
        },
        message="Complaint details retrieved.",
    )


def _iso_utc(dt_value) -> str | None:
    if dt_value is None:
        return None
    if hasattr(dt_value, "isoformat"):
        text = dt_value.isoformat()
        if dt_value.tzinfo is None:
            return f"{text}Z"
        return text
    return str(dt_value)


def _duplicate_response_for_existing(existing: dict):
    inc_val = existing.get("incident_time")
    inc_iso = inc_val.isoformat() if hasattr(inc_val, "isoformat") else inc_val
    return success_response(
        data={
            "id": int(existing["id"]),
            "tracking_code": existing["tracking_code"],
            "complaint_id": existing["tracking_code"],
            "status": existing["status"],
            "category": existing.get("category"),
            "route_number": existing.get("route_number"),
            "district": existing.get("district"),
            "town_area": existing.get("town_area"),
            "boarding_stop": existing.get("boarding_stop"),
            "reporter_name": "Anonymous" if existing.get("is_anonymous") else existing.get("reporter_name"),
            "is_anonymous": bool(existing.get("is_anonymous")),
            "incident_time": inc_iso,
            "created_at": _iso_utc(existing.get("created_at")),
            "reporter_linked": existing.get("reporter_user_id") is not None,
            "duplicate_prevented": True,
        },
        message="Duplicate submission prevented; returning existing complaint reference.",
        status_code=200,
    )


def _cleanup_orphan_files(written_paths: list[Path]) -> None:
    for path in written_paths:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass


@complaints_bp.post("")
def create_complaint():
    body, uploaded_files = _parse_complaint_request()

    idempotency_key = (
        body.get("idempotency_key") or request.headers.get("X-Idempotency-Key") or ""
    ).strip()[:64] or None

    # Fast-path idempotency check before validation/transaction
    if idempotency_key:
        existing = query_one(
            "SELECT id, tracking_code, status, category, route_number, district, town_area, boarding_stop, "
            "reporter_name, is_anonymous, incident_time, created_at, reporter_user_id "
            "FROM complaints WHERE idempotency_key = %s LIMIT 1",
            (idempotency_key,),
        )
        if existing and existing.get("tracking_code"):
            return _duplicate_response_for_existing(existing)

    forwarded = (request.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
    client_ip = forwarded or request.remote_addr or "unknown"
    max_submits = int(current_app.config.get("PUBLIC_RATE_LIMIT_MAX", 30))
    window_sec = int(current_app.config.get("PUBLIC_RATE_LIMIT_WINDOW_SEC", 60))
    submit_key = f"complaint_submit:{client_ip}"
    limited, retry_after = auth_rate_limiter.is_limited(submit_key, max_submits, window_sec)
    if limited:
        raise RateLimitError("Too many complaint submissions. Please wait before trying again.", retry_after=retry_after)
    auth_rate_limiter.record_failure(submit_key, window_sec)

    actor = _extract_request_actor()
    reporter_user_id = actor["user_id"] if actor else None

    reporter_name = (body.get("reporter_name") or (actor["full_name"] if actor else "") or "").strip() or None
    raw_phone = (body.get("reporter_phone") or (actor.get("phone") if actor else "") or "").strip()
    reporter_phone = normalize_phone(raw_phone) if raw_phone else None
    reporter_email = (body.get("reporter_email") or (actor.get("email") if actor else "") or "").strip().lower() or None

    route_number = (body.get("route_number") or "").strip()
    district = (body.get("district") or "").strip() or None
    town_area = (body.get("town_area") or "").strip() or None
    boarding_stop = (body.get("boarding_stop") or "").strip()
    category = (body.get("category") or "").strip()
    description = (body.get("description") or "").strip()
    confirmed = body.get("confirmed")
    if confirmed is None:
        # Preserve compatibility with direct API callers in earlier modules unless explicitly False
        confirmed = True

    location_source = (body.get("location_source") or "manual").strip().lower()
    location_consent = body.get("location_consent") in (True, 1, "1", "true", "True")
    raw_lat = body.get("latitude")
    raw_lng = body.get("longitude")
    latitude = None
    longitude = None

    errors = []
    if location_source not in {"gps", "manual", "none"}:
        errors.append({"field": "location_source", "message": "Location source must be gps, manual, or none."})
    if raw_lat is not None and raw_lat != "" or raw_lng is not None and raw_lng != "":
        try:
            latitude = round(float(raw_lat), 6)
            longitude = round(float(raw_lng), 6)
            if not (-90.0 <= latitude <= 90.0) or not (-180.0 <= longitude <= 180.0):
                errors.append({"field": "latitude", "message": "Coordinates are out of valid latitude/longitude range."})
        except (TypeError, ValueError):
            errors.append({"field": "latitude", "message": "Latitude and longitude must be valid decimal coordinates."})
        if not location_consent:
            errors.append(
                {
                    "field": "location_consent",
                    "message": "Explicit user consent is required to store incident coordinates.",
                }
            )
    elif location_source == "gps" and not location_consent:
        errors.append(
            {
                "field": "location_consent",
                "message": "Explicit user consent is required for GPS location collection.",
            }
        )
    if reporter_phone and not is_valid_phone(reporter_phone):
        errors.append({"field": "reporter_phone", "message": "Please provide a valid mobile number."})
    if reporter_email and not is_valid_email(reporter_email):
        errors.append({"field": "reporter_email", "message": "Please provide a valid email address."})
    if not route_number:
        errors.append({"field": "route_number", "message": "Bus route number is required."})
    if not boarding_stop:
        errors.append({"field": "boarding_stop", "message": "Bus-stop name is required."})
    if not category or category not in VALID_CATEGORIES:
        errors.append({"field": "category", "message": "Please select a valid complaint category."})
    if len(description) < 10:
        errors.append(
            {"field": "description", "message": "Incident description must be at least 10 characters."}
        )
    if not confirmed:
        errors.append({"field": "confirmed", "message": "Please confirm your details before submitting."})
    if errors:
        raise ValidationError("Invalid complaint submission.", details=errors)

    max_by_kind = {
        "photo": int(current_app.config.get("MAX_PHOTO_FILE_MB", 10)),
        "video": int(current_app.config.get("MAX_VIDEO_FILE_MB", 25)),
        "audio": int(current_app.config.get("MAX_AUDIO_FILE_MB", 15)),
    }
    scanner_mode = current_app.config.get("EVIDENCE_SCANNER_MODE", "builtin")
    max_evidence_mb = int(current_app.config.get("MAX_EVIDENCE_FILE_MB", 25))
    upload_folder = current_app.config["UPLOAD_FOLDER"]

    if uploaded_files:
        validate_evidence_files(
            uploaded_files,
            max_files=int(current_app.config.get("MAX_EVIDENCE_FILES", 5)),
            max_mb=max_evidence_mb,
            max_mb_by_kind=max_by_kind,
            scanner_mode=scanner_mode,
        )

    incident_dt = _parse_incident_datetime(body)
    priority = (body.get("priority") or "medium").strip().lower()
    if priority not in {"low", "medium", "high", "critical"}:
        priority = "medium"
    language_code = (body.get("language_code") or "en").strip().lower()
    if language_code not in {"en", "ta"}:
        language_code = "en"
    is_anonymous = 1 if body.get("is_anonymous") in (True, 1, "1", "true", "True") else 0
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)

    voice_original_transcript = (body.get("voice_original_transcript") or "").strip()[:5000]
    voice_translated_transcript = (body.get("voice_translated_transcript") or "").strip()[:5000]
    voice_language_code = (
        body.get("voice_language_code") or ("ta-IN" if language_code == "ta" else "en-IN")
    ).strip()[:16]
    try:
        voice_duration_seconds = max(0, int(body.get("voice_duration_seconds") or 0))
    except (TypeError, ValueError):
        voice_duration_seconds = 0

    ai_prediction = classify_complaint_text(
        description,
        context={"boarding_stop": boarding_stop, "route_number": route_number},
    )

    written_paths: list[Path] = []

    def _persist_transaction(cursor):
        # Re-check idempotency inside transaction boundary before allocating a sequence number
        if idempotency_key:
            cursor.execute(
                "SELECT id, tracking_code, status, category, route_number, district, town_area, boarding_stop, "
                "reporter_name, is_anonymous, incident_time, created_at, reporter_user_id "
                "FROM complaints WHERE idempotency_key = %s LIMIT 1",
                (idempotency_key,),
            )
            dup_row = cursor.fetchone()
            if dup_row and dup_row.get("tracking_code"):
                return {"duplicate_row": dup_row}

        tracking_code, _seq_num, registry_id = allocate_next_complaint_id(
            cursor,
            seq_year=now_utc.year,
            reporter_user_id=reporter_user_id,
        )

        now_utc_str = now_utc.strftime("%Y-%m-%d %H:%M:%S")
        cursor.execute(
            "INSERT INTO complaints (tracking_code, idempotency_key, reporter_user_id, reporter_name, "
            "reporter_phone, reporter_email, bus_registration, route_number, district, town_area, "
            "boarding_stop, latitude, longitude, location_source, location_consent, incident_time, "
            "category, priority, status, language_code, description, is_anonymous, created_at, updated_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'submitted', %s, %s, %s, %s, %s)",
            (
                tracking_code,
                idempotency_key,
                reporter_user_id,
                None if is_anonymous else reporter_name,
                None if is_anonymous else reporter_phone,
                None if is_anonymous else reporter_email,
                (body.get("bus_registration") or "").strip() or None,
                route_number,
                district,
                town_area,
                boarding_stop,
                latitude,
                longitude,
                location_source,
                1 if location_consent else 0,
                incident_dt.strftime("%Y-%m-%d %H:%M:%S"),
                category,
                priority,
                language_code,
                description,
                is_anonymous,
                now_utc_str,
                now_utc_str,
            ),
        )
        new_id = int(cursor.lastrowid)

        cursor.execute(
            "UPDATE complaint_id_registry SET complaint_row_id = %s WHERE id = %s",
            (new_id, registry_id),
        )

        saved_evidence = []
        if uploaded_files:
            saved_evidence = save_evidence_files(
                new_id,
                uploaded_files,
                upload_folder,
                max_mb=max_evidence_mb,
                max_mb_by_kind=max_by_kind,
                scanner_mode=scanner_mode,
                cursor=cursor,
                written_paths=written_paths,
            )
        else:
            evidence_names = body.get("evidence_filenames") or []
            for fname in evidence_names:
                clean_name = str(fname).strip()[:255]
                if clean_name:
                    media_kind = classify_media_kind(clean_name)
                    cursor.execute(
                        "INSERT INTO complaint_evidence (complaint_id, file_name, file_type, media_kind) "
                        "VALUES (%s, %s, %s, %s)",
                        (new_id, clean_name, media_kind, media_kind),
                    )
                    ev_id = int(cursor.lastrowid)
                    saved_evidence.append({"id": ev_id, "file_name": clean_name, "media_kind": media_kind})

        cursor.execute(
            "INSERT INTO complaint_updates (complaint_id, actor_user_id, previous_status, new_status, remarks, created_at) "
            "VALUES (%s, %s, NULL, 'submitted', %s, %s)",
            (new_id, reporter_user_id, f"Complaint submitted with tracking code {tracking_code}.", now_utc_str),
        )

        save_ai_prediction(cursor, new_id, category, ai_prediction)
        routing_info = upsert_complaint_routing(
            cursor,
            complaint_id=new_id,
            tracking_code=tracking_code,
            bus_operator=body.get("bus_operator"),
            route_number=route_number,
            district=district,
            town_area=town_area,
            boarding_stop=boarding_stop,
            category=category,
        )
        notify_complaint_submitted(
            cursor,
            complaint_id=new_id,
            tracking_code=tracking_code,
            reporter_user_id=reporter_user_id,
            route_number=route_number,
            district=district,
        )

        if reporter_user_id:
            cursor.execute("DELETE FROM complaint_drafts WHERE user_id = %s", (reporter_user_id,))

        if voice_original_transcript:
            cursor.execute(
                "INSERT INTO voice_transcripts (complaint_id, language_code, transcript_text, duration_seconds) "
                "VALUES (%s, %s, %s, %s)",
                (new_id, voice_language_code, voice_original_transcript, voice_duration_seconds),
            )
        if voice_translated_transcript and voice_translated_transcript != voice_original_transcript:
            cursor.execute(
                "INSERT INTO voice_transcripts (complaint_id, language_code, transcript_text, duration_seconds) "
                "VALUES (%s, %s, %s, %s)",
                (new_id, "en-translated", voice_translated_transcript, voice_duration_seconds),
            )

        return {
            "duplicate_row": None,
            "id": new_id,
            "tracking_code": tracking_code,
            "saved_evidence": saved_evidence,
            "routing_info": routing_info,
        }

    tx_result = None
    for attempt in range(4):
        try:
            tx_result = run_in_transaction(_persist_transaction)
            break
        except DatabaseError as exc:
            _cleanup_orphan_files(written_paths)
            written_paths.clear()
            mysql_code = exc.details.get("mysql_code") if exc.details else None
            # Retry transient InnoDB deadlock or lock-wait timeout cleanly before failing
            if mysql_code in {1205, 1213} and attempt < 3:
                continue
            # Handle concurrent duplicate idempotency race cleanly after rollback
            if idempotency_key and mysql_code == 1062:
                existing = query_one(
                    "SELECT id, tracking_code, status, category, route_number, district, town_area, boarding_stop, "
                    "reporter_name, is_anonymous, incident_time, created_at, reporter_user_id "
                    "FROM complaints WHERE idempotency_key = %s LIMIT 1",
                    (idempotency_key,),
                )
                if existing and existing.get("tracking_code"):
                    return _duplicate_response_for_existing(existing)
            raise
        except Exception:
            _cleanup_orphan_files(written_paths)
            raise

    if tx_result.get("duplicate_row"):
        return _duplicate_response_for_existing(tx_result["duplicate_row"])

    tracking_code = tx_result["tracking_code"]
    saved_evidence = tx_result["saved_evidence"]
    routing_info = tx_result.get("routing_info") or get_routing_for_complaint(tx_result["id"])
    mongo_synced = sync_complaint_to_mongo(tx_result["id"])
    receipt_token = generate_receipt_confirm_token(tracking_code)
    return success_response(
        data={
            "id": tx_result["id"],
            "tracking_code": tracking_code,
            "complaint_id": tracking_code,
            "status": "submitted",
            "category": category,
            "route_number": route_number,
            "bus_operator": routing_info.get("bus_operator"),
            "bus_registration": (body.get("bus_registration") or "").strip() or None,
            "district": district,
            "town_area": town_area,
            "boarding_stop": boarding_stop,
            "reporter_name": "Anonymous" if is_anonymous else reporter_name,
            "is_anonymous": bool(is_anonymous),
            "incident_time": incident_dt.isoformat(),
            "created_at": _iso_utc(now_utc),
            "reporter_linked": reporter_user_id is not None,
            "evidence_count": len(saved_evidence),
            "evidence": saved_evidence,
            "department_routing": routing_info,
            "receipt_token": receipt_token,
            "mongo_synced": mongo_synced,
            "ai_classification": {
                **ai_prediction,
                "final_category": category,
                "human_decision": "pending",
            },
        },
        message="Complaint registered successfully.",
        status_code=201,
    )
