"""Pluggable Email (SMTP) and SMS delivery providers with graceful failure handling."""

from __future__ import annotations

from email.message import EmailMessage
import json
import smtplib
from urllib.error import URLError
from urllib.request import Request, urlopen
from flask import current_app


def send_email_notification(recipient_email: str | None, subject: str, body: str) -> dict:
    """Send email via configured SMTP provider; never raise on unconfigured or transient failures."""
    if not recipient_email:
        return {"status": "skipped_unconfigured", "provider_name": "smtp", "error_message": "Recipient has no email."}

    try:
        cfg = current_app.config if current_app else {}
    except RuntimeError:
        cfg = {}

    provider = str(cfg.get("EMAIL_PROVIDER", "disabled")).strip().lower()
    smtp_host = str(cfg.get("SMTP_HOST", "")).strip()
    if provider == "disabled" or not smtp_host:
        return {
            "status": "skipped_unconfigured",
            "provider_name": provider or "disabled",
            "error_message": "SMTP provider not configured.",
        }

    # Optional hook for automated tests or custom callable adapter
    custom_sender = cfg.get("NOTIFICATION_EMAIL_SENDER")
    if callable(custom_sender):
        try:
            custom_sender(recipient_email, subject, body)
            return {"status": "delivered", "provider_name": provider, "error_message": None}
        except Exception as exc:
            return {"status": "failed", "provider_name": provider, "error_message": str(exc)[:250]}

    try:
        msg = EmailMessage()
        msg["Subject"] = subject[:160]
        msg["From"] = str(cfg.get("SMTP_FROM", "noreply@womenbusrights.org"))
        msg["To"] = recipient_email
        msg.set_content(body)

        smtp_port = int(cfg.get("SMTP_PORT", 587))
        smtp_user = str(cfg.get("SMTP_USER", "")).strip()
        smtp_pass = str(cfg.get("SMTP_PASSWORD", "")).strip()

        with smtplib.SMTP(smtp_host, smtp_port, timeout=5) as server:
            server.ehlo()
            if smtp_port in {587, 465}:
                try:
                    server.starttls()
                except smtplib.SMTPException:
                    pass
            if smtp_user and smtp_pass:
                server.login(smtp_user, smtp_pass)
            server.send_message(msg)
        return {"status": "delivered", "provider_name": provider or "smtp", "error_message": None}
    except Exception as exc:
        return {"status": "failed", "provider_name": provider or "smtp", "error_message": str(exc)[:250]}


def send_sms_notification(recipient_phone: str | None, message_text: str) -> dict:
    """Send SMS via configured approved provider webhook; never raise on unconfigured or failures."""
    if not recipient_phone:
        return {"status": "skipped_unconfigured", "provider_name": "sms", "error_message": "Recipient has no phone."}

    try:
        cfg = current_app.config if current_app else {}
    except RuntimeError:
        cfg = {}

    provider = str(cfg.get("SMS_PROVIDER", "disabled")).strip().lower()
    webhook_url = str(cfg.get("SMS_WEBHOOK_URL", "")).strip()
    if provider == "disabled" or not webhook_url:
        return {
            "status": "skipped_unconfigured",
            "provider_name": provider or "disabled",
            "error_message": "SMS provider not configured.",
        }

    custom_sender = cfg.get("NOTIFICATION_SMS_SENDER")
    if callable(custom_sender):
        try:
            custom_sender(recipient_phone, message_text)
            return {"status": "delivered", "provider_name": provider, "error_message": None}
        except Exception as exc:
            return {"status": "failed", "provider_name": provider, "error_message": str(exc)[:250]}

    try:
        payload = json.dumps({"to": recipient_phone, "message": message_text[:300]}).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        api_key = str(cfg.get("SMS_API_KEY", "")).strip()
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        req = Request(webhook_url, data=payload, headers=headers, method="POST")
        with urlopen(req, timeout=5) as resp:
            if 200 <= resp.status < 300:
                return {"status": "delivered", "provider_name": provider, "error_message": None}
            return {
                "status": "failed",
                "provider_name": provider,
                "error_message": f"HTTP {resp.status}",
            }
    except (URLError, Exception) as exc:
        return {"status": "failed", "provider_name": provider, "error_message": str(exc)[:250]}
