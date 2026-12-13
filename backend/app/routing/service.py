"""Persistence, MongoDB document sync, and signed receipt-token helpers for Government Department Routing."""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import hmac
import json
from flask import current_app
from app.database import execute_write, query_all, query_one
from app.database.mongo_store import build_complaint_mongo_document, upsert_complaint_document
from app.routing.rules import resolve_department_routing, serialize_routing_record


def _now_utc_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _receipt_secret() -> bytes:
    try:
        secret = current_app.config.get("JWT_SECRET_KEY") or current_app.config.get("SECRET_KEY") or "dev-receipt-key"
    except RuntimeError:
        secret = "dev-receipt-key"
    return str(secret).encode("utf-8")


def generate_receipt_confirm_token(tracking_code: str) -> str:
    """Create HMAC token so an anonymous submitter's receipt page can confirm external submission safely."""
    code = tracking_code.strip().upper()
    return hmac.new(_receipt_secret(), code.encode("utf-8"), hashlib.sha256).hexdigest()


def verify_receipt_confirm_token(tracking_code: str, token: str | None) -> bool:
    if not token or not tracking_code:
        return False
    expected = generate_receipt_confirm_token(tracking_code)
    return hmac.compare_digest(expected, token.strip())


def upsert_complaint_routing(
    cursor_or_none,
    *,
    complaint_id: int,
    tracking_code: str,
    bus_operator: str | None = None,
    route_number: str | None = None,
    district: str | None = None,
    town_area: str | None = None,
    boarding_stop: str | None = None,
    category: str | None = None,
    department_override: dict | None = None,
) -> dict:
    """Resolve and persist department routing for a complaint inside or outside a transaction."""
    resolved = department_override or resolve_department_routing(
        bus_operator=bus_operator,
        route_number=route_number,
        district=district,
        town_area=town_area,
        boarding_stop=boarding_stop,
        category=category,
    )
    channels_json = json.dumps(resolved.get("official_channels") or [], ensure_ascii=False)
    now_str = _now_utc_str()

    check_sql = "SELECT complaint_id FROM complaint_department_routing WHERE complaint_id = %s LIMIT 1"
    if cursor_or_none is not None:
        cursor_or_none.execute(check_sql, (int(complaint_id),))
        existing = cursor_or_none.fetchone()
    else:
        existing = query_one(check_sql, (int(complaint_id),))

    if existing:
        upd_sql = (
            "UPDATE complaint_department_routing "
            "SET bus_operator = COALESCE(%s, bus_operator), department_code = %s, department_name = %s, "
            "authority_office = %s, official_channels_json = %s, updated_at = %s "
            "WHERE complaint_id = %s"
        )
        upd_params = (
            (bus_operator or "").strip() or None,
            resolved["department_code"],
            resolved["department_name"],
            resolved["authority_office"],
            channels_json,
            now_str,
            int(complaint_id),
        )
        if cursor_or_none is not None:
            cursor_or_none.execute(upd_sql, upd_params)
        else:
            execute_write(upd_sql, upd_params)
    else:
        ins_sql = (
            "INSERT INTO complaint_department_routing "
            "(complaint_id, tracking_code, bus_operator, department_code, department_name, authority_office, "
            "official_channels_json, external_integration_available, external_submission_confirmed, created_at, updated_at) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, 0, 0, %s, %s)"
        )
        ins_params = (
            int(complaint_id),
            tracking_code.strip().upper(),
            (bus_operator or "").strip() or None,
            resolved["department_code"],
            resolved["department_name"],
            resolved["authority_office"],
            channels_json,
            now_str,
            now_str,
        )
        if cursor_or_none is not None:
            cursor_or_none.execute(ins_sql, ins_params)
        else:
            execute_write(ins_sql, ins_params)

    return resolved


def get_routing_for_complaint(complaint_id: int, complaint_row: dict | None = None) -> dict:
    row = query_one(
        "SELECT * FROM complaint_department_routing WHERE complaint_id = %s LIMIT 1",
        (int(complaint_id),),
    )
    return serialize_routing_record(row, complaint_row=complaint_row)


def sync_complaint_to_mongo(complaint_id: int) -> bool:
    """Read unified complaint + routing + evidence + timeline and sync to MongoDB 8.3."""
    comp = query_one(
        "SELECT c.*, u.full_name AS assigned_officer_name, u.depot_code AS assigned_officer_depot "
        "FROM complaints c LEFT JOIN users u ON u.id = c.assigned_officer_id "
        "WHERE c.id = %s LIMIT 1",
        (int(complaint_id),),
    )
    if not comp or not comp.get("tracking_code"):
        return False

    routing_row = query_one(
        "SELECT * FROM complaint_department_routing WHERE complaint_id = %s LIMIT 1",
        (int(complaint_id),),
    )
    if not routing_row:
        resolved = resolve_department_routing(
            route_number=comp.get("route_number"),
            district=comp.get("district"),
            town_area=comp.get("town_area"),
            boarding_stop=comp.get("boarding_stop"),
            category=comp.get("category"),
        )
        routing_row = {
            **resolved,
            "official_channels_json": json.dumps(resolved.get("official_channels") or [], ensure_ascii=False),
            "external_submission_confirmed": 0,
        }

    evidence_rows = query_all(
        "SELECT id, file_name, file_type, media_kind, file_size_bytes, scan_status, uploaded_at "
        "FROM complaint_evidence WHERE complaint_id = %s ORDER BY id ASC",
        (int(complaint_id),),
    )
    timeline_rows = query_all(
        "SELECT previous_status, new_status, entry_kind, remarks, is_internal, created_at "
        "FROM complaint_updates WHERE complaint_id = %s ORDER BY created_at ASC, id ASC",
        (int(complaint_id),),
    )

    doc = build_complaint_mongo_document(
        comp,
        routing_row=routing_row,
        evidence_rows=evidence_rows,
        timeline_rows=timeline_rows,
    )
    return upsert_complaint_document(doc)
