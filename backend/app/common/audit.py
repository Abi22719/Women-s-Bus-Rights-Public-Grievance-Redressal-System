"""Shared audit-log writer for admin, officer, and AI reviewer actions."""

from datetime import datetime, timezone
import json
from flask import request
from app.database import execute_write


def record_audit_log(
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
