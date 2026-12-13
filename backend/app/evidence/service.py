"""Evidence handling, signature verification, malware scanning, and secure storage service."""

import hashlib
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import uuid
from werkzeug.utils import secure_filename
from app.database import execute_write
from app.errors import ValidationError

PHOTO_EXTS = {"jpg", "jpeg", "png"}
VIDEO_EXTS = {"mp4", "webm"}
AUDIO_EXTS = {"mp3", "wav", "webm", "ogg", "m4a"}
ALLOWED_EXTENSIONS = PHOTO_EXTS | VIDEO_EXTS | AUDIO_EXTS

ALLOWED_MIME_TYPES = sorted(
    {
        "image/jpeg",
        "image/png",
        "video/mp4",
        "video/webm",
        "audio/mpeg",
        "audio/mp3",
        "audio/wav",
        "audio/x-wav",
        "audio/webm",
        "audio/ogg",
        "audio/mp4",
    }
)

EXTENSION_SIGNATURES = {
    "jpg": {"jpeg"},
    "jpeg": {"jpeg"},
    "png": {"png"},
    "mp4": {"mp4"},
    "m4a": {"mp4"},
    "webm": {"ebml"},
    "wav": {"wav"},
    "mp3": {"mp3"},
    "ogg": {"ogg"},
}

SAFE_MIME_BY_EXT = {
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
    "mp4": "video/mp4",
    "m4a": "audio/mp4",
    "webm": "video/webm",
    "wav": "audio/wav",
    "mp3": "audio/mpeg",
    "ogg": "audio/ogg",
}

DANGEROUS_DOUBLE_EXT_RE = re.compile(
    r"\.(php\d*|phtml|exe|dll|sh|bash|bat|cmd|ps1|js|mjs|ts|jsp|asp|aspx|html?|svg|py|pl)\.",
    re.IGNORECASE,
)
EICAR_SIGNATURE = b"EICAR-STANDARD-ANTIVIRUS-TEST-FILE"
SCRIPT_MARKERS = (b"<?php", b"<script", b"<svg", b"<!doctype html", b"<html")


def classify_media_kind(filename: str, mimetype: str = "") -> str:
    """Determine canonical media_kind, preferring audio/* MIME for shared containers such as WebM."""
    ext = Path(filename).suffix.lstrip(".").lower()
    mime = (mimetype or "").lower()
    if ext in PHOTO_EXTS or mime.startswith("image/"):
        return "photo"
    if mime.startswith("audio/") or (ext in AUDIO_EXTS and ext not in VIDEO_EXTS):
        return "audio"
    if ext in VIDEO_EXTS or mime.startswith("video/"):
        return "video"
    return "document"


def detect_file_signature(header: bytes) -> str | None:
    """Inspect magic bytes of uploaded file header to verify its real binary container."""
    if not header:
        return None
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if header.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WAVE":
        return "wav"
    if header.startswith(b"\x1a\x45\xdf\xa3"):
        return "ebml"
    if header.startswith(b"OggS"):
        return "ogg"
    if len(header) >= 12 and header[4:8] == b"ftyp":
        return "mp4"
    if header.startswith(b"ID3") or (len(header) >= 2 and header[0] == 0xFF and (header[1] & 0xE0) == 0xE0):
        return "mp3"
    return None


def scan_uploaded_bytes(raw_bytes: bytes, filename: str, scanner_mode: str = "builtin") -> str:
    """Scan uploaded content for malware test signatures, executables, or embedded web scripts."""
    if not raw_bytes:
        raise ValidationError(
            f"File '{filename}' is empty and cannot be uploaded.",
            details={"field": "evidence", "code": "EMPTY_FILE"},
        )

    if EICAR_SIGNATURE in raw_bytes:
        raise ValidationError(
            f"File '{filename}' failed security scanning and was blocked.",
            details={"field": "evidence", "code": "MALICIOUS_FILE_BLOCKED"},
        )

    head = raw_bytes[:4096]
    if head.startswith((b"MZ", b"\x7fELF", b"#!", b"\xcf\xfa\xed\xfe", b"\xfe\xed\xfa\xcf")):
        raise ValidationError(
            f"Executable payload detected in '{filename}' and blocked.",
            details={"field": "evidence", "code": "EXECUTABLE_BLOCKED"},
        )

    head_lower = head.lower()
    if any(marker in head_lower for marker in SCRIPT_MARKERS):
        raise ValidationError(
            f"Active script or markup content in '{filename}' was blocked.",
            details={"field": "evidence", "code": "SCRIPT_BLOCKED"},
        )

    if (scanner_mode or "builtin").strip().lower() == "clamav":
        clamscan_bin = shutil.which("clamscan")
        if clamscan_bin:
            with tempfile.NamedTemporaryFile(delete=True) as tmp:
                tmp.write(raw_bytes)
                tmp.flush()
                proc = subprocess.run(
                    [clamscan_bin, "--no-summary", tmp.name],
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
            if proc.returncode == 1:
                raise ValidationError(
                    f"Antivirus scanner blocked '{filename}'.",
                    details={"field": "evidence", "code": "MALICIOUS_FILE_BLOCKED"},
                )

    return "clean"


def _effective_limit_mb(media_kind: str, max_mb: int, max_mb_by_kind: dict | None) -> int:
    if max_mb_by_kind and media_kind in max_mb_by_kind:
        return min(max_mb, int(max_mb_by_kind[media_kind]))
    return max_mb


def _validate_single_file(
    file_obj,
    max_mb: int,
    max_mb_by_kind: dict | None = None,
    scanner_mode: str = "builtin",
) -> dict:
    raw_name = file_obj.filename or ""
    if DANGEROUS_DOUBLE_EXT_RE.search(raw_name):
        raise ValidationError(
            f"Suspicious double file extension rejected for '{raw_name}'.",
            details={"field": "evidence", "code": "UNSAFE_FILENAME"},
        )

    ext = Path(raw_name).suffix.lstrip(".").lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValidationError(
            f"Unsupported evidence file format: .{ext or 'unknown'}.",
            details={"field": "evidence", "allowed": sorted(ALLOWED_EXTENSIONS)},
        )

    file_obj.stream.seek(0)
    raw_bytes = file_obj.stream.read()
    file_obj.stream.seek(0)

    size_bytes = len(raw_bytes)
    if size_bytes == 0:
        raise ValidationError(
            f"File '{raw_name}' is empty and cannot be uploaded.",
            details={"field": "evidence", "code": "EMPTY_FILE"},
        )

    media_kind = classify_media_kind(raw_name, getattr(file_obj, "mimetype", "") or "")
    limit_mb = _effective_limit_mb(media_kind, max_mb, max_mb_by_kind)
    if size_bytes > limit_mb * 1024 * 1024:
        raise ValidationError(
            f"File '{raw_name}' exceeds the {limit_mb} MB limit.",
            details={"field": "evidence", "max_mb": limit_mb},
        )

    scan_status = scan_uploaded_bytes(raw_bytes, raw_name, scanner_mode=scanner_mode)

    detected_sig = detect_file_signature(raw_bytes[:64])
    expected_sigs = EXTENSION_SIGNATURES.get(ext, set())
    if not detected_sig or detected_sig not in expected_sigs:
        raise ValidationError(
            f"File contents of '{raw_name}' do not match a valid .{ext} media file.",
            details={"field": "evidence", "code": "INVALID_FILE_SIGNATURE", "extension": ext},
        )

    resolved_mime = getattr(file_obj, "mimetype", "") or SAFE_MIME_BY_EXT.get(ext, "application/octet-stream")
    if ext == "webm" and media_kind == "audio":
        resolved_mime = "audio/webm"
    elif resolved_mime in {"", "application/octet-stream"}:
        resolved_mime = SAFE_MIME_BY_EXT.get(ext, "application/octet-stream")

    safe_display_name = secure_filename(raw_name) or f"evidence-{uuid.uuid4().hex[:8]}.{ext}"
    sha256_hash = hashlib.sha256(raw_bytes).hexdigest()

    return {
        "file_obj": file_obj,
        "ext": ext,
        "safe_name": safe_display_name,
        "media_kind": media_kind,
        "file_type": resolved_mime[:80],
        "file_size_bytes": size_bytes,
        "sha256_hash": sha256_hash,
        "scan_status": scan_status,
        "raw_bytes": raw_bytes,
    }


def validate_evidence_files(
    files: list,
    max_files: int = 5,
    max_mb: int = 25,
    max_mb_by_kind: dict | None = None,
    scanner_mode: str = "builtin",
) -> list[dict]:
    """Validate count, extensions, magic-byte signatures, size caps, and security scan results."""
    non_empty = [f for f in files if f and f.filename]
    if len(non_empty) > max_files:
        raise ValidationError(
            f"At most {max_files} evidence files can be uploaded per complaint.",
            details={"field": "evidence", "max_files": max_files},
        )

    validated = []
    for f in non_empty:
        validated.append(
            _validate_single_file(
                f,
                max_mb=max_mb,
                max_mb_by_kind=max_mb_by_kind,
                scanner_mode=scanner_mode,
            )
        )
    return validated


def save_evidence_files(
    complaint_id: int,
    files: list,
    upload_root: Path,
    max_mb: int = 25,
    max_mb_by_kind: dict | None = None,
    scanner_mode: str = "builtin",
    cursor=None,
    written_paths: list[Path] | None = None,
) -> list[dict]:
    """Store validated files under UUID-generated filenames outside web-executable directories."""
    validated_items = validate_evidence_files(
        files,
        max_files=max(len(files), 1),
        max_mb=max_mb,
        max_mb_by_kind=max_mb_by_kind,
        scanner_mode=scanner_mode,
    )

    root_resolved = Path(upload_root).resolve()
    target_dir = (root_resolved / str(int(complaint_id))).resolve()
    if not target_dir.is_relative_to(root_resolved):
        raise ValidationError("Invalid evidence storage location.", details={"field": "evidence"})
    target_dir.mkdir(parents=True, exist_ok=True)

    insert_sql = (
        "INSERT INTO complaint_evidence "
        "(complaint_id, file_name, file_type, media_kind, file_size_bytes, storage_path, sha256_hash, scan_status) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)"
    )

    saved = []
    for item in validated_items:
        stored_filename = f"{uuid.uuid4().hex}.{item['ext']}"
        dest = (target_dir / stored_filename).resolve()
        if not dest.is_relative_to(target_dir):
            raise ValidationError("Invalid evidence storage filename.", details={"field": "evidence"})

        dest.write_bytes(item["raw_bytes"])
        if written_paths is not None:
            written_paths.append(dest)
        rel_path = f"{int(complaint_id)}/{stored_filename}"
        params = (
            complaint_id,
            item["safe_name"],
            item["file_type"],
            item["media_kind"],
            item["file_size_bytes"],
            rel_path,
            item["sha256_hash"],
            item["scan_status"],
        )
        if cursor is not None:
            cursor.execute(insert_sql, params)
            ev_id = int(cursor.lastrowid)
        else:
            ev_id = execute_write(insert_sql, params)

        saved.append(
            {
                "id": ev_id,
                "file_name": item["safe_name"],
                "media_kind": item["media_kind"],
                "file_type": item["file_type"],
                "file_size_bytes": item["file_size_bytes"],
                "scan_status": item["scan_status"],
            }
        )
    return saved
