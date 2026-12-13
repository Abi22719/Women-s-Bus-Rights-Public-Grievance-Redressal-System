"""Notification dispatch, deduplication, privacy sanitization, preferences, and documented escalation rules."""

from __future__ import annotations

from datetime import datetime, timezone
from app.ai.preprocess import strip_pii_for_ai
from app.common.audit import record_audit_log
from app.database import execute_write, query_all, query_one, run_in_transaction
from app.notifications.providers import send_email_notification, send_sms_notification

DEFAULT_ESCALATION_RULES = [
    {
        "rule_code": "unassigned_24h",
        "rule_name": "Unassigned Complaint Alert (Admin)",
        "trigger_condition": "unassigned_hours",
        "threshold_hours": 24,
        "target_role": "admin",
        "is_active": 1,
        "service_policy_note": "Notify administrators when a submitted complaint awaits officer assignment beyond the configured service window.",
    },
    {
        "rule_code": "pending_investigation_48h",
        "rule_name": "Pending Investigation Reminder (Officer)",
        "trigger_condition": "pending_investigation_hours",
        "threshold_hours": 48,
        "target_role": "officer",
        "is_active": 1,
        "service_policy_note": "Remind the assigned officer if investigation acceptance or progress is still pending after assignment.",
    },
    {
        "rule_code": "sla_overdue_deadline",
        "rule_name": "Overdue Service SLA Escalation (Admin & Officer)",
        "trigger_condition": "overdue_hours",
        "threshold_hours": 168,
        "target_role": "admin",
        "is_active": 1,
        "service_policy_note": "Configured service review threshold (7 days default) — internal operational escalation only, not a statutory deadline.",
    },
]

ESCALATION_EVENT_TYPES = {
    "admin_unassigned_complaint",
    "admin_overdue_complaint",
    "officer_pending_reminder",
    "officer_deadline_reminder",
}


def _now_utc() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _now_utc_str() -> str:
    return _now_utc().strftime("%Y-%m-%d %H:%M:%S")


def _as_naive_utc(value) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError:
        return None


def sanitize_preview_text(text: str) -> str:
    """Strip emails, phone numbers, and excess length so sensitive complaint data never leaks in previews."""
    cleaned = " ".join(strip_pii_for_ai(text or "").split())
    return cleaned[:240]


def get_user_preferences(user_id: int) -> dict:
    row = query_one(
        "SELECT user_id, in_app_enabled, email_enabled, sms_enabled, "
        "status_updates_enabled, escalation_alerts_enabled "
        "FROM notification_preferences WHERE user_id = %s LIMIT 1",
        (int(user_id),),
    )
    if not row:
        return {
            "user_id": int(user_id),
            "in_app_enabled": True,
            "email_enabled": True,
            "sms_enabled": False,
            "status_updates_enabled": True,
            "escalation_alerts_enabled": True,
        }
    return {
        "user_id": int(row["user_id"]),
        "in_app_enabled": bool(row.get("in_app_enabled", 1)),
        "email_enabled": bool(row.get("email_enabled", 1)),
        "sms_enabled": bool(row.get("sms_enabled", 0)),
        "status_updates_enabled": bool(row.get("status_updates_enabled", 1)),
        "escalation_alerts_enabled": bool(row.get("escalation_alerts_enabled", 1)),
    }


def _fetch_user_contact(cursor_or_none, user_id: int) -> dict | None:
    sql = "SELECT id, email, phone, role, is_active FROM users WHERE id = %s LIMIT 1"
    if cursor_or_none is not None:
        cursor_or_none.execute(sql, (int(user_id),))
        return cursor_or_none.fetchone()
    return query_one(sql, (int(user_id),))


def _record_delivery(
    cursor_or_none,
    notification_id: int,
    channel: str,
    status: str,
    provider_name: str,
    error_message: str | None = None,
    attempted_at: str | None = None,
) -> None:
    sql = (
        "INSERT INTO notification_deliveries "
        "(notification_id, channel, status, provider_name, error_message, attempted_at) "
        "VALUES (%s, %s, %s, %s, %s, %s)"
    )
    params = (
        int(notification_id),
        channel,
        status,
        provider_name[:64],
        error_message[:255] if error_message else None,
        attempted_at or _now_utc_str(),
    )
    if cursor_or_none is not None:
        cursor_or_none.execute(sql, params)
    else:
        execute_write(sql, params)


def dispatch_notification(
    cursor_or_none,
    *,
    recipient_user_id: int | None,
    recipient_role: str,
    event_type: str,
    title: str,
    preview_text: str,
    dedup_key: str,
    complaint_id: int | None = None,
    tracking_code: str | None = None,
) -> int | None:
    """Create a deduplicated notification and record multi-channel delivery attempts safely."""
    if not recipient_user_id:
        return None
    uid = int(recipient_user_id)
    dkey = str(dedup_key).strip()[:128]
    if not dkey:
        dkey = f"{event_type}:{tracking_code or complaint_id or 'global'}"

    # Check user category preference
    prefs = get_user_preferences(uid)
    is_esc = event_type in ESCALATION_EVENT_TYPES
    if is_esc and not prefs["escalation_alerts_enabled"]:
        return None
    if not is_esc and not prefs["status_updates_enabled"]:
        return None

    # Deduplication guard
    check_sql = "SELECT id FROM notifications WHERE recipient_user_id = %s AND dedup_key = %s LIMIT 1"
    if cursor_or_none is not None:
        cursor_or_none.execute(check_sql, (uid, dkey))
        existing = cursor_or_none.fetchone()
    else:
        existing = query_one(check_sql, (uid, dkey))
    if existing:
        return None

    safe_title = sanitize_preview_text(title)[:160]
    safe_preview = sanitize_preview_text(preview_text)
    now_str = _now_utc_str()

    ins_sql = (
        "INSERT INTO notifications "
        "(recipient_user_id, recipient_role, complaint_id, tracking_code, event_type, "
        "title, preview_text, dedup_key, is_read, created_at) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 0, %s)"
    )
    ins_params = (
        uid,
        recipient_role if recipient_role in {"citizen", "officer", "admin"} else "citizen",
        int(complaint_id) if complaint_id is not None else None,
        tracking_code[:32] if tracking_code else None,
        event_type[:64],
        safe_title,
        safe_preview,
        dkey,
        now_str,
    )
    if cursor_or_none is not None:
        cursor_or_none.execute(ins_sql, ins_params)
        notif_id = int(cursor_or_none.lastrowid or 0)
    else:
        notif_id = int(execute_write(ins_sql, ins_params) or 0)

    if not notif_id:
        return None

    # 1. In-app channel delivery record
    if prefs["in_app_enabled"]:
        _record_delivery(cursor_or_none, notif_id, "in_app", "delivered", "in_app_db", attempted_at=now_str)
    else:
        _record_delivery(cursor_or_none, notif_id, "in_app", "skipped_disabled", "user_preference", attempted_at=now_str)

    # Fetch user contact for optional email / SMS dispatch (graceful on unconfigured/failure)
    user_contact = _fetch_user_contact(cursor_or_none, uid) or {}

    if prefs["email_enabled"]:
        res_email = send_email_notification(user_contact.get("email"), safe_title, safe_preview)
        _record_delivery(
            cursor_or_none,
            notif_id,
            "email",
            res_email["status"],
            res_email["provider_name"],
            res_email.get("error_message"),
            attempted_at=now_str,
        )
    else:
        _record_delivery(cursor_or_none, notif_id, "email", "skipped_disabled", "user_preference", attempted_at=now_str)

    if prefs["sms_enabled"]:
        res_sms = send_sms_notification(user_contact.get("phone"), f"{safe_title}: {safe_preview}")
        _record_delivery(
            cursor_or_none,
            notif_id,
            "sms",
            res_sms["status"],
            res_sms["provider_name"],
            res_sms.get("error_message"),
            attempted_at=now_str,
        )
    else:
        _record_delivery(cursor_or_none, notif_id, "sms", "skipped_disabled", "user_preference", attempted_at=now_str)

    return notif_id


def _active_admin_ids(cursor_or_none) -> list[int]:
    sql = "SELECT id FROM users WHERE role = 'admin' AND is_active = 1"
    if cursor_or_none is not None:
        cursor_or_none.execute(sql)
        rows = cursor_or_none.fetchall()
    else:
        rows = query_all(sql)
    return [int(r["id"]) for r in rows if r.get("id") is not None]


def notify_complaint_submitted(
    cursor_or_none,
    *,
    complaint_id: int,
    tracking_code: str,
    reporter_user_id: int | None,
    route_number: str,
    district: str | None,
) -> None:
    """Notify passenger of successful submission and alert admins of a new complaint."""
    loc = district or "Tamil Nadu"
    if reporter_user_id:
        dispatch_notification(
            cursor_or_none,
            recipient_user_id=reporter_user_id,
            recipient_role="citizen",
            event_type="complaint_submitted",
            title=f"Complaint Submitted ({tracking_code})",
            preview_text=f"Your complaint for Route {route_number} ({loc}) has been registered with ID {tracking_code}.",
            dedup_key=f"complaint_submitted:{tracking_code}",
            complaint_id=complaint_id,
            tracking_code=tracking_code,
        )

    for admin_id in _active_admin_ids(cursor_or_none):
        dispatch_notification(
            cursor_or_none,
            recipient_user_id=admin_id,
            recipient_role="admin",
            event_type="admin_new_complaint",
            title=f"New Complaint Received ({tracking_code})",
            preview_text=f"New complaint {tracking_code} received for Route {route_number} ({loc}), awaiting triage.",
            dedup_key=f"admin_new_complaint:{tracking_code}",
            complaint_id=complaint_id,
            tracking_code=tracking_code,
        )


def notify_officer_assigned(
    cursor_or_none,
    *,
    complaint_id: int,
    tracking_code: str,
    reporter_user_id: int | None,
    route_number: str,
    district: str | None,
    new_officer_id: int,
    new_officer_name: str,
    previous_officer_id: int | None = None,
) -> None:
    """Notify passenger, assigned/reassigned officer(s), and admins on officer assignment changes."""
    loc = district or "Tamil Nadu"
    is_reassigned = previous_officer_id is not None and int(previous_officer_id) != int(new_officer_id)

    if reporter_user_id:
        dispatch_notification(
            cursor_or_none,
            recipient_user_id=reporter_user_id,
            recipient_role="citizen",
            event_type="assigned_for_review",
            title=f"Complaint Assigned ({tracking_code})",
            preview_text=f"Complaint {tracking_code} (Route {route_number}, {loc}) has been assigned to an authorized depot officer.",
            dedup_key=f"assigned_for_review:{tracking_code}:{new_officer_id}",
            complaint_id=complaint_id,
            tracking_code=tracking_code,
        )

    dispatch_notification(
        cursor_or_none,
        recipient_user_id=new_officer_id,
        recipient_role="officer",
        event_type="officer_reassigned" if is_reassigned else "officer_new_assignment",
        title=f"{'Case Reassigned' if is_reassigned else 'New Assignment'}: {tracking_code}",
        preview_text=f"Complaint {tracking_code} on Route {route_number} ({loc}) is assigned to your desk for investigation.",
        dedup_key=f"{'officer_reassigned' if is_reassigned else 'officer_new_assignment'}:{tracking_code}:{new_officer_id}",
        complaint_id=complaint_id,
        tracking_code=tracking_code,
    )

    if is_reassigned:
        dispatch_notification(
            cursor_or_none,
            recipient_user_id=int(previous_officer_id),
            recipient_role="officer",
            event_type="officer_reassigned",
            title=f"Case Reassigned Away: {tracking_code}",
            preview_text=f"Complaint {tracking_code} on Route {route_number} has been reassigned by an administrator.",
            dedup_key=f"officer_reassigned_away:{tracking_code}:{previous_officer_id}->{new_officer_id}",
            complaint_id=complaint_id,
            tracking_code=tracking_code,
        )

    for admin_id in _active_admin_ids(cursor_or_none):
        dispatch_notification(
            cursor_or_none,
            recipient_user_id=admin_id,
            recipient_role="admin",
            event_type="admin_assignment_update",
            title=f"Officer Assignment Updated ({tracking_code})",
            preview_text=f"Complaint {tracking_code} assigned to {new_officer_name} (Route {route_number}).",
            dedup_key=f"admin_assignment_update:{tracking_code}:{new_officer_id}",
            complaint_id=complaint_id,
            tracking_code=tracking_code,
        )


def notify_department_forwarded(
    cursor_or_none,
    *,
    complaint_id: int,
    tracking_code: str,
    reporter_user_id: int | None,
    department_name: str,
    external_ref: str | None = None,
) -> None:
    """Dispatch forwarding / external submission acknowledgement notification."""
    if reporter_user_id:
        detail = (
            f"External submission confirmed for {tracking_code} under {department_name} (Ref: {external_ref})."
            if external_ref
            else f"Complaint {tracking_code} has been routed to {department_name} inside the portal."
        )
        dispatch_notification(
            cursor_or_none,
            recipient_user_id=reporter_user_id,
            recipient_role="citizen",
            event_type="forwarding_acknowledgement",
            title=f"Department Routing Update ({tracking_code})",
            preview_text=detail,
            dedup_key=f"forwarding_ack:{tracking_code}:{external_ref or department_name[:24]}",
            complaint_id=complaint_id,
            tracking_code=tracking_code,
        )


def notify_complaint_escalated(
    cursor_or_none,
    *,
    complaint_id: int,
    tracking_code: str,
    reporter_user_id: int | None,
    assigned_officer_id: int | None,
    reason: str,
) -> None:
    """Alert officer, admins, and passenger when an overdue complaint is escalated."""
    if assigned_officer_id:
        dispatch_notification(
            cursor_or_none,
            recipient_user_id=assigned_officer_id,
            recipient_role="officer",
            event_type="officer_deadline_reminder",
            title=f"Escalated Urgent Case ({tracking_code})",
            preview_text=f"Complaint {tracking_code} escalated for urgent review: {reason}",
            dedup_key=f"escalated_officer:{tracking_code}:{_now_utc_str()[:13]}",
            complaint_id=complaint_id,
            tracking_code=tracking_code,
        )
    for admin_id in _active_admin_ids(cursor_or_none):
        dispatch_notification(
            cursor_or_none,
            recipient_user_id=admin_id,
            recipient_role="admin",
            event_type="admin_overdue_complaint",
            title=f"Overdue Complaint Escalated ({tracking_code})",
            preview_text=f"Complaint {tracking_code} escalated: {reason}",
            dedup_key=f"escalated_admin:{tracking_code}:{_now_utc_str()[:13]}",
            complaint_id=complaint_id,
            tracking_code=tracking_code,
        )
    if reporter_user_id:
        dispatch_notification(
            cursor_or_none,
            recipient_user_id=reporter_user_id,
            recipient_role="citizen",
            event_type="escalation_update",
            title=f"Complaint Escalated ({tracking_code})",
            preview_text=f"Complaint {tracking_code} has been escalated to urgent priority review.",
            dedup_key=f"escalated_citizen:{tracking_code}:{_now_utc_str()[:13]}",
            complaint_id=complaint_id,
            tracking_code=tracking_code,
        )


STATUS_EVENT_MAP = {
    "received": ("complaint_received", "Complaint Received"),
    "under_review": ("assigned_for_review", "Complaint Under Review"),
    "assigned": ("assigned_for_review", "Complaint Assigned for Review"),
    "investigation": ("investigation_started", "Investigation Started"),
    "action_taken": ("action_taken", "Action Taken on Complaint"),
    "resolved": ("complaint_resolved", "Complaint Resolved"),
    "closed": ("complaint_closed", "Complaint Closed"),
    "rejected": ("complaint_closed", "Complaint Status Updated"),
}


def notify_status_change(
    cursor_or_none,
    *,
    complaint_id: int,
    tracking_code: str,
    reporter_user_id: int | None,
    route_number: str,
    new_status: str,
    entry_kind: str = "status_update",
) -> None:
    """Notify passenger cleanly for lifecycle milestones & information requests without exposing private/internal notes."""
    if not reporter_user_id:
        return

    if entry_kind == "info_request":
        event_type = "additional_info_requested"
        title = f"Additional Information Requested ({tracking_code})"
        preview = (
            f"An authorized transport officer requested additional clarification for complaint {tracking_code} "
            f"(Route {route_number}). Please check Track Complaint for details."
        )
        dedup_key = f"info_request:{tracking_code}:{_now_utc().strftime('%Y%m%d%H%M')}"
    else:
        mapped = STATUS_EVENT_MAP.get(new_status)
        if not mapped:
            return
        event_type, heading = mapped
        title = f"{heading} ({tracking_code})"
        preview = f"Your complaint {tracking_code} for Route {route_number} is now in '{new_status.replace('_', ' ')}' stage."
        dedup_key = f"status:{tracking_code}:{new_status}"

    dispatch_notification(
        cursor_or_none,
        recipient_user_id=reporter_user_id,
        recipient_role="citizen",
        event_type=event_type,
        title=title,
        preview_text=preview,
        dedup_key=dedup_key,
        complaint_id=complaint_id,
        tracking_code=tracking_code,
    )


def ensure_default_escalation_rules(cursor_or_none=None) -> list[dict]:
    """Return persisted admin-configured escalation rules, seeding defaults if empty."""
    if cursor_or_none is not None:
        cursor_or_none.execute("SELECT * FROM escalation_rules ORDER BY id ASC")
        rows = cursor_or_none.fetchall()
    else:
        rows = query_all("SELECT * FROM escalation_rules ORDER BY id ASC")

    if not rows:
        for rule in DEFAULT_ESCALATION_RULES:
            sql = (
                "INSERT INTO escalation_rules "
                "(rule_code, rule_name, trigger_condition, threshold_hours, target_role, is_active, service_policy_note) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s)"
            )
            params = (
                rule["rule_code"],
                rule["rule_name"],
                rule["trigger_condition"],
                rule["threshold_hours"],
                rule["target_role"],
                rule["is_active"],
                rule["service_policy_note"],
            )
            if cursor_or_none is not None:
                cursor_or_none.execute(sql, params)
            else:
                execute_write(sql, params)
        if cursor_or_none is not None:
            cursor_or_none.execute("SELECT * FROM escalation_rules ORDER BY id ASC")
            rows = cursor_or_none.fetchall()
        else:
            rows = query_all("SELECT * FROM escalation_rules ORDER BY id ASC")

    return [
        {
            "id": int(r["id"]),
            "rule_code": r["rule_code"],
            "rule_name": r["rule_name"],
            "trigger_condition": r["trigger_condition"],
            "threshold_hours": int(r["threshold_hours"]),
            "target_role": r["target_role"],
            "is_active": bool(r.get("is_active", 1)),
            "service_policy_note": r.get("service_policy_note") or "",
        }
        for r in rows
    ]


def run_escalation_sweep(actor_admin_id: int | None = None, now_utc: datetime | None = None) -> dict:
    """Evaluate active documented admin escalation rules against open complaints without duplicate alerts."""
    ref_now = (now_utc or _now_utc()).replace(tzinfo=None)
    rules = ensure_default_escalation_rules()
    active_rules = [r for r in rules if r["is_active"]]

    open_complaints = query_all(
        "SELECT id, tracking_code, route_number, district, status, assigned_officer_id, "
        "assigned_at, officer_accepted_at, created_at, updated_at "
        "FROM complaints "
        "WHERE tracking_code IS NOT NULL AND status NOT IN ('resolved', 'closed', 'rejected')"
    )
    admin_ids = _active_admin_ids(None)
    today_tag = ref_now.strftime("%Y-%m-%d")

    counts = {
        "evaluated_complaints": len(open_complaints),
        "unassigned_alerts": 0,
        "pending_officer_reminders": 0,
        "overdue_admin_alerts": 0,
        "officer_deadline_reminders": 0,
    }

    for comp in open_complaints:
        cid = int(comp["id"])
        code = comp["tracking_code"]
        route = comp.get("route_number") or "-"
        dist = comp.get("district") or "Tamil Nadu"
        created_dt = _as_naive_utc(comp.get("created_at"))
        assigned_dt = _as_naive_utc(comp.get("assigned_at"))
        assigned_officer_id = comp.get("assigned_officer_id")
        accepted_at = comp.get("officer_accepted_at")

        age_hours = ((ref_now - created_dt).total_seconds() / 3600.0) if created_dt else 0.0
        assigned_age_hours = ((ref_now - assigned_dt).total_seconds() / 3600.0) if assigned_dt else age_hours

        for rule in active_rules:
            cond = rule["trigger_condition"]
            thresh = int(rule["threshold_hours"])

            if cond == "unassigned_hours" and assigned_officer_id is None and age_hours >= thresh:
                for aid in admin_ids:
                    nid = dispatch_notification(
                        None,
                        recipient_user_id=aid,
                        recipient_role="admin",
                        event_type="admin_unassigned_complaint",
                        title=f"Unassigned Complaint Alert ({code})",
                        preview_text=f"Complaint {code} (Route {route}, {dist}) has remained unassigned for {int(age_hours)}h (rule: {thresh}h).",
                        dedup_key=f"esc_unassigned:{code}:{today_tag}",
                        complaint_id=cid,
                        tracking_code=code,
                    )
                    if nid:
                        counts["unassigned_alerts"] += 1

            elif (
                cond == "pending_investigation_hours"
                and assigned_officer_id is not None
                and comp.get("status") == "assigned"
                and not accepted_at
                and assigned_age_hours >= thresh
            ):
                nid = dispatch_notification(
                    None,
                    recipient_user_id=int(assigned_officer_id),
                    recipient_role="officer",
                    event_type="officer_pending_reminder",
                    title=f"Pending Investigation Reminder ({code})",
                    preview_text=f"Assigned case {code} (Route {route}) has awaited investigation acceptance for {int(assigned_age_hours)}h.",
                    dedup_key=f"esc_pending_inv:{code}:{assigned_officer_id}:{today_tag}",
                    complaint_id=cid,
                    tracking_code=code,
                )
                if nid:
                    counts["pending_officer_reminders"] += 1

            elif cond == "overdue_hours" and age_hours >= thresh:
                for aid in admin_ids:
                    nid = dispatch_notification(
                        None,
                        recipient_user_id=aid,
                        recipient_role="admin",
                        event_type="admin_overdue_complaint",
                        title=f"Overdue Service SLA Alert ({code})",
                        preview_text=f"Open complaint {code} (Route {route}, {dist}) exceeded configured {thresh}h service threshold ({int(age_hours)}h).",
                        dedup_key=f"esc_overdue_admin:{code}:{today_tag}",
                        complaint_id=cid,
                        tracking_code=code,
                    )
                    if nid:
                        counts["overdue_admin_alerts"] += 1

                if assigned_officer_id is not None:
                    nid = dispatch_notification(
                        None,
                        recipient_user_id=int(assigned_officer_id),
                        recipient_role="officer",
                        event_type="officer_deadline_reminder",
                        title=f"Service Deadline Reminder ({code})",
                        preview_text=f"Assigned complaint {code} (Route {route}) reached the configured {thresh}h service threshold.",
                        dedup_key=f"esc_deadline_off:{code}:{assigned_officer_id}:{today_tag}",
                        complaint_id=cid,
                        tracking_code=code,
                    )
                    if nid:
                        counts["officer_deadline_reminders"] += 1

    if actor_admin_id:
        record_audit_log(
            None,
            actor_admin_id,
            "ESCALATION_SWEEP",
            "escalation",
            "rules_engine",
            f"Ran escalation sweep across {counts['evaluated_complaints']} open complaint(s)",
            counts,
        )

    return counts
