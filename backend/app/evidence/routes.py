"""Evidence blueprint: configuration, authenticated uploads, reviewer access, and secure file streaming."""

from pathlib import Path
from flask import Blueprint, current_app, g, make_response, request, send_file
from app.common.decorators import require_auth
from app.common.responses import success_response
from app.database import query_all, query_one
from app.errors import AuthorizationError, NotFoundError, ValidationError
from app.evidence.service import (
    ALLOWED_EXTENSIONS,
    ALLOWED_MIME_TYPES,
    save_evidence_files,
    validate_evidence_files,
)

evidence_bp = Blueprint("evidence", __name__, url_prefix="/api/v1/evidence")


def _iso_dt(value):
    return value.isoformat() if hasattr(value, "isoformat") else value


def _max_size_by_kind() -> dict[str, int]:
    return {
        "photo": int(current_app.config.get("MAX_PHOTO_FILE_MB", 10)),
        "video": int(current_app.config.get("MAX_VIDEO_FILE_MB", 25)),
        "audio": int(current_app.config.get("MAX_AUDIO_FILE_MB", 15)),
    }


def _can_access_complaint(actor: dict, complaint: dict) -> bool:
    if actor["role"] == "admin":
        return True
    if actor["role"] == "officer":
        assigned_id = complaint.get("assigned_officer_id")
        return assigned_id is not None and int(assigned_id) == int(actor["user_id"])
    reporter_id = complaint.get("reporter_user_id")
    return reporter_id is not None and int(reporter_id) == int(actor["user_id"])


@evidence_bp.get("/config")
def get_evidence_config():
    return success_response(
        data={
            "module": "evidence",
            "ready": True,
            "max_files": int(current_app.config.get("MAX_EVIDENCE_FILES", 5)),
            "max_file_mb": int(current_app.config.get("MAX_EVIDENCE_FILE_MB", 25)),
            "max_size_mb_by_kind": _max_size_by_kind(),
            "allowed_extensions": sorted(ALLOWED_EXTENSIONS),
            "allowed_mime_types": ALLOWED_MIME_TYPES,
            "accepted_media_kinds": ["photo", "video", "audio"],
            "scanner_enabled": True,
            "scanner_mode": current_app.config.get("EVIDENCE_SCANNER_MODE", "builtin"),
        },
        message="Evidence configuration loaded.",
    )


@evidence_bp.get("/complaint/<tracking_code>")
@require_auth
def list_complaint_evidence(tracking_code: str):
    code = tracking_code.strip().upper()
    complaint = query_one(
        "SELECT id, tracking_code, reporter_user_id, assigned_officer_id FROM complaints WHERE tracking_code = %s LIMIT 1",
        (code,),
    )
    if not complaint:
        raise NotFoundError(f"Complaint '{code}' was not found.")
    if not _can_access_complaint(g.current_actor, complaint):
        raise AuthorizationError("Only the submitting passenger or authorized reviewers can view evidence.")

    rows = query_all(
        "SELECT id, complaint_id, file_name, file_type, media_kind, file_size_bytes, scan_status, notes, uploaded_at "
        "FROM complaint_evidence WHERE complaint_id = %s ORDER BY uploaded_at ASC",
        (complaint["id"],),
    )
    items = []
    for row in rows:
        item = dict(row)
        item.pop("storage_path", None)
        if item.get("uploaded_at") is not None:
            item["uploaded_at"] = _iso_dt(item["uploaded_at"])
        items.append(item)

    return success_response(
        data={"tracking_code": complaint["tracking_code"], "evidence": items},
        message="Complaint evidence list loaded.",
        meta={"count": len(items)},
    )


@evidence_bp.post("/complaint/<tracking_code>")
@require_auth
def upload_additional_complaint_evidence(tracking_code: str):
    code = tracking_code.strip().upper()
    complaint = query_one(
        "SELECT id, tracking_code, reporter_user_id, assigned_officer_id FROM complaints WHERE tracking_code = %s LIMIT 1",
        (code,),
    )
    if not complaint:
        raise NotFoundError(f"Complaint '{code}' was not found.")

    actor = g.current_actor
    if actor["role"] != "admin" and (
        complaint.get("reporter_user_id") is None or int(complaint["reporter_user_id"]) != int(actor["user_id"])
    ):
        raise AuthorizationError("Only the submitting passenger can attach additional evidence.")

    uploaded_files = [
        f for f in (request.files.getlist("evidence") or request.files.getlist("files")) if f and f.filename
    ]
    if not uploaded_files:
        raise ValidationError("Please select at least one evidence file to upload.", details={"field": "evidence"})

    existing_rows = query_all(
        "SELECT id FROM complaint_evidence WHERE complaint_id = %s",
        (complaint["id"],),
    )
    max_files = int(current_app.config.get("MAX_EVIDENCE_FILES", 5))
    remaining_slots = max(0, max_files - len(existing_rows))
    if len(uploaded_files) > remaining_slots:
        raise ValidationError(
            f"At most {max_files} evidence files can be attached per complaint ({remaining_slots} slot(s) remaining).",
            details={"field": "evidence", "max_files": max_files, "remaining_slots": remaining_slots},
        )

    max_mb = int(current_app.config.get("MAX_EVIDENCE_FILE_MB", 25))
    max_by_kind = _max_size_by_kind()
    scanner_mode = current_app.config.get("EVIDENCE_SCANNER_MODE", "builtin")

    validate_evidence_files(
        uploaded_files,
        max_files=remaining_slots,
        max_mb=max_mb,
        max_mb_by_kind=max_by_kind,
        scanner_mode=scanner_mode,
    )
    saved = save_evidence_files(
        int(complaint["id"]),
        uploaded_files,
        current_app.config["UPLOAD_FOLDER"],
        max_mb=max_mb,
        max_mb_by_kind=max_by_kind,
        scanner_mode=scanner_mode,
    )

    return success_response(
        data={"tracking_code": complaint["tracking_code"], "uploaded": saved, "count": len(saved)},
        message="Evidence files uploaded securely.",
        status_code=201,
    )


@evidence_bp.get("/<int:evidence_id>/file")
@require_auth
def get_evidence_file(evidence_id: int):
    row = query_one(
        "SELECT ce.id, ce.complaint_id, ce.file_name, ce.file_type, ce.media_kind, ce.storage_path, "
        "c.reporter_user_id, c.assigned_officer_id "
        "FROM complaint_evidence ce "
        "JOIN complaints c ON c.id = ce.complaint_id "
        "WHERE ce.id = %s LIMIT 1",
        (evidence_id,),
    )
    if not row:
        raise NotFoundError(f"Evidence item '{evidence_id}' was not found.")

    if not _can_access_complaint(g.current_actor, row):
        raise AuthorizationError("You do not have permission to access this evidence file.")

    storage_rel = row.get("storage_path")
    if not storage_rel:
        raise NotFoundError("This evidence entry has metadata only and no stored binary file.")

    upload_root = Path(current_app.config["UPLOAD_FOLDER"]).resolve()
    file_path = (upload_root / storage_rel).resolve()
    if not file_path.is_relative_to(upload_root) or not file_path.is_file():
        raise NotFoundError("Stored evidence file could not be located on the server.")

    as_attachment = request.args.get("download") in {"1", "true", "yes"}
    response = make_response(
        send_file(
            file_path,
            mimetype=row.get("file_type") or "application/octet-stream",
            as_attachment=as_attachment,
            download_name=row.get("file_name") or file_path.name,
            conditional=True,
        )
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "private, no-store"
    return response
