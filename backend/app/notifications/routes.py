"""Module 16: Notification Centre, Preferences, Delivery History, and Escalation Rules Blueprint."""

from __future__ import annotations

from datetime import datetime, timezone
from flask import Blueprint, g, request
from app.common.audit import record_audit_log
from app.common.decorators import require_auth, require_roles
from app.common.responses import success_response
from app.database import execute_write, query_all, query_one, run_in_transaction
from app.errors import AuthorizationError, NotFoundError, ValidationError
from app.notifications.service import (
    ensure_default_escalation_rules,
    get_user_preferences,
    run_escalation_sweep,
)

notifications_bp = Blueprint("notifications", __name__, url_prefix="/api/v1/notifications")


def _iso_utc(value) -> str | None:
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        text = value.isoformat()
        return f"{text}Z" if value.tzinfo is None else text
    return str(value)


@notifications_bp.get("")
@require_auth
def list_my_notifications():
    """Return authenticated user's notifications, unread count, delivery history, and preferences."""
    uid = int(g.current_actor["user_id"])
    unread_only = request.args.get("unread_only") in {"1", "true", "yes"}

    rows = query_all(
        "SELECT id, recipient_user_id, recipient_role, complaint_id, tracking_code, "
        "event_type, title, preview_text, is_read, read_at, created_at "
        "FROM notifications WHERE recipient_user_id = %s "
        "ORDER BY created_at DESC, id DESC LIMIT 100",
        (uid,),
    )

    notif_ids = [int(r["id"]) for r in rows if r.get("id") is not None]
    deliveries_by_nid: dict[int, list[dict]] = {nid: [] for nid in notif_ids}
    if notif_ids:
        deliv_rows = query_all(
            "SELECT id, notification_id, channel, status, provider_name, error_message, attempted_at "
            "FROM notification_deliveries ORDER BY id ASC"
        )
        for d in deliv_rows:
            nid = int(d["notification_id"])
            if nid in deliveries_by_nid:
                deliveries_by_nid[nid].append(
                    {
                        "id": int(d["id"]),
                        "channel": d["channel"],
                        "status": d["status"],
                        "provider_name": d.get("provider_name"),
                        "error_message": d.get("error_message"),
                        "attempted_at": _iso_utc(d.get("attempted_at")),
                    }
                )

    unread_count = sum(1 for r in rows if not r.get("is_read"))
    if unread_only:
        rows = [r for r in rows if not r.get("is_read")]

    items = [
        {
            "id": int(r["id"]),
            "recipient_role": r.get("recipient_role"),
            "tracking_code": r.get("tracking_code"),
            "event_type": r.get("event_type"),
            "title": r.get("title"),
            "preview_text": r.get("preview_text"),
            "is_read": bool(r.get("is_read")),
            "read_at": _iso_utc(r.get("read_at")),
            "created_at": _iso_utc(r.get("created_at")),
            "deliveries": deliveries_by_nid.get(int(r["id"]), []),
        }
        for r in rows
    ]

    return success_response(
        data={
            "notifications": items,
            "unread_count": unread_count,
            "preferences": get_user_preferences(uid),
        },
        message="Notifications retrieved.",
    )


@notifications_bp.patch("/<int:notification_id>/read")
@require_auth
def mark_notification_read(notification_id: int):
    uid = int(g.current_actor["user_id"])
    row = query_one(
        "SELECT id, recipient_user_id, is_read FROM notifications WHERE id = %s LIMIT 1",
        (notification_id,),
    )
    if not row:
        raise NotFoundError("Notification not found.")
    if int(row["recipient_user_id"]) != uid:
        raise AuthorizationError("You can only mark your own notifications as read.")

    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    execute_write(
        "UPDATE notifications SET is_read = 1, read_at = COALESCE(read_at, %s) WHERE id = %s AND recipient_user_id = %s",
        (now_str, notification_id, uid),
    )
    return success_response(
        data={"id": notification_id, "is_read": True, "read_at": f"{now_str.replace(' ', 'T')}Z"},
        message="Notification marked as read.",
    )


@notifications_bp.post("/read-all")
@require_auth
def mark_all_notifications_read():
    uid = int(g.current_actor["user_id"])
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    execute_write(
        "UPDATE notifications SET is_read = 1, read_at = COALESCE(read_at, %s) WHERE recipient_user_id = %s AND is_read = 0",
        (now_str, uid),
    )
    return success_response(data={"all_read": True}, message="All notifications marked as read.")


@notifications_bp.get("/preferences")
@require_auth
def get_my_preferences():
    uid = int(g.current_actor["user_id"])
    return success_response(data={"preferences": get_user_preferences(uid)}, message="Notification preferences loaded.")


@notifications_bp.put("/preferences")
@require_auth
def update_my_preferences():
    uid = int(g.current_actor["user_id"])
    body = request.get_json(silent=True) or {}
    in_app = 1 if body.get("in_app_enabled", True) else 0
    email = 1 if body.get("email_enabled", True) else 0
    sms = 1 if body.get("sms_enabled", False) else 0
    status_upd = 1 if body.get("status_updates_enabled", True) else 0
    esc_alerts = 1 if body.get("escalation_alerts_enabled", True) else 0

    execute_write(
        "INSERT INTO notification_preferences "
        "(user_id, in_app_enabled, email_enabled, sms_enabled, status_updates_enabled, escalation_alerts_enabled) "
        "VALUES (%s, %s, %s, %s, %s, %s) "
        "ON DUPLICATE KEY UPDATE "
        "in_app_enabled = VALUES(in_app_enabled), email_enabled = VALUES(email_enabled), "
        "sms_enabled = VALUES(sms_enabled), status_updates_enabled = VALUES(status_updates_enabled), "
        "escalation_alerts_enabled = VALUES(escalation_alerts_enabled)",
        (uid, in_app, email, sms, status_upd, esc_alerts),
    )
    return success_response(
        data={"preferences": get_user_preferences(uid)},
        message="Notification preferences saved.",
    )


@notifications_bp.get("/escalation-rules")
@require_roles("admin")
def get_escalation_rules():
    rules = ensure_default_escalation_rules()
    return success_response(
        data={
            "rules": rules,
            "policy_notice": "Escalation rules strictly follow administrator-configured internal service thresholds.",
        },
        message="Escalation rules retrieved.",
    )


@notifications_bp.put("/escalation-rules")
@require_roles("admin")
def update_escalation_rules():
    body = request.get_json(silent=True) or {}
    rules_in = body.get("rules")
    if not isinstance(rules_in, list) or not rules_in:
        raise ValidationError("A non-empty rules list is required.", details={"field": "rules"})

    ensure_default_escalation_rules()
    admin_id = int(g.current_actor["user_id"])
    validated = []
    for item in rules_in:
        code = str(item.get("rule_code") or "").strip()[:64]
        if not code:
            raise ValidationError("Each rule requires rule_code.", details={"field": "rules"})
        try:
            hours = int(item.get("threshold_hours"))
        except (TypeError, ValueError) as exc:
            raise ValidationError("threshold_hours must be an integer.", details={"field": "threshold_hours"}) from exc
        if not (1 <= hours <= 720):
            raise ValidationError("threshold_hours must be between 1 and 720.", details={"field": "threshold_hours"})
        is_active = 1 if item.get("is_active", True) else 0
        note = str(item.get("service_policy_note") or "").strip()[:255]
        validated.append((code, hours, is_active, note))

    def _op(cursor):
        for code, hours, is_active, note in validated:
            cursor.execute(
                "UPDATE escalation_rules SET threshold_hours = %s, is_active = %s, "
                "service_policy_note = COALESCE(NULLIF(%s, ''), service_policy_note), updated_by = %s "
                "WHERE rule_code = %s",
                (hours, is_active, note, admin_id, code),
            )
        record_audit_log(
            cursor,
            admin_id,
            "UPDATE_ESCALATION_RULES",
            "escalation_rules",
            "service_rules",
            "Updated documented escalation rule thresholds",
            {"rules": [{"rule_code": c, "threshold_hours": h, "is_active": bool(a)} for c, h, a, _ in validated]},
        )

    run_in_transaction(_op)
    return success_response(
        data={"rules": ensure_default_escalation_rules()},
        message="Escalation rules updated.",
    )


@notifications_bp.post("/escalations/run")
@require_roles("admin")
def trigger_escalation_sweep():
    admin_id = int(g.current_actor["user_id"])
    counts = run_escalation_sweep(actor_admin_id=admin_id)
    return success_response(data={"sweep": counts}, message="Escalation sweep completed.")
