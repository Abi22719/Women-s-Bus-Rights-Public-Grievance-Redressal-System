"""MongoDB 8.3 complaint document store synced alongside MySQL operational tables."""

from __future__ import annotations

from datetime import datetime, timezone
import json
import logging
import threading
import time
from flask import current_app
from pymongo import MongoClient
from pymongo.errors import PyMongoError

logger = logging.getLogger(__name__)

_client_lock = threading.Lock()
_cached_client: MongoClient | None = None
_cached_uri: str | None = None


def _iso_utc(value) -> str | None:
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        text = value.isoformat()
        return f"{text}Z" if getattr(value, "tzinfo", None) is None else text
    return str(value)


def _get_mongo_cfg() -> dict:
    try:
        cfg = current_app.config if current_app else {}
    except RuntimeError:
        cfg = {}
    return {
        "enabled": bool(cfg.get("MONGO_ENABLED", True)),
        "uri": str(cfg.get("MONGO_URI", "mongodb://127.0.0.1:27017")).strip(),
        "db_name": str(cfg.get("MONGO_DB_NAME", "women_bus_rights")).strip() or "women_bus_rights",
        "timeout_ms": int(cfg.get("MONGO_TIMEOUT_MS", 2000)),
        "override": cfg.get("MONGO_CLIENT_OVERRIDE"),
    }


def get_mongo_database():
    """Return configured MongoDB database handle or None when disabled."""
    cfg = _get_mongo_cfg()
    if cfg["override"] is not None:
        return cfg["override"][cfg["db_name"]]
    if not cfg["enabled"] or not cfg["uri"]:
        return None

    global _cached_client, _cached_uri
    with _client_lock:
        if _cached_client is None or _cached_uri != cfg["uri"]:
            _cached_client = MongoClient(cfg["uri"], serverSelectionTimeoutMS=cfg["timeout_ms"])
            _cached_uri = cfg["uri"]
        return _cached_client[cfg["db_name"]]


def check_mongo_health() -> dict:
    """Run a ping check against MongoDB without exposing connection credentials."""
    started = time.perf_counter()
    cfg = _get_mongo_cfg()
    if not cfg["enabled"] and cfg["override"] is None:
        return {
            "connected": False,
            "status": "disabled",
            "available": False,
            "database_type": "MongoDB",
            "database": cfg["db_name"],
            "latency_ms": 0.0,
        }
    try:
        db = get_mongo_database()
        if db is None:
            return {
                "connected": False,
                "status": "disabled",
                "available": False,
                "database_type": "MongoDB",
                "database": cfg["db_name"],
                "latency_ms": 0.0,
            }
        db.command("ping")
        complaints_count = db["complaints"].count_documents({})
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        return {
            "connected": True,
            "status": "connected",
            "available": True,
            "database_type": "MongoDB",
            "database": cfg["db_name"],
            "complaints_documents": int(complaints_count),
            "latency_ms": elapsed_ms,
        }
    except Exception as exc:
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        logger.warning("MongoDB health check failed: %s", exc)
        return {
            "connected": False,
            "status": "disconnected",
            "available": False,
            "database_type": "MongoDB",
            "database": cfg["db_name"],
            "latency_ms": elapsed_ms,
            "error": {"code": "MONGO_UNAVAILABLE", "message": "MongoDB service is currently unavailable."},
        }


def build_complaint_mongo_document(
    complaint_row: dict,
    *,
    routing_row: dict | None = None,
    evidence_rows: list[dict] | None = None,
    timeline_rows: list[dict] | None = None,
    assigned_officer: dict | None = None,
) -> dict:
    """Build complete MongoDB complaint document covering passenger, bus, location, evidence, routing, and status."""
    is_anonymous = bool(complaint_row.get("is_anonymous"))
    raw_channels = (routing_row or {}).get("official_channels_json")
    official_channels = []
    if isinstance(raw_channels, list):
        official_channels = raw_channels
    elif isinstance(raw_channels, str) and raw_channels.strip():
        try:
            official_channels = json.loads(raw_channels)
        except json.JSONDecodeError:
            official_channels = []

    return {
        "tracking_code": complaint_row["tracking_code"],
        "mysql_complaint_id": int(complaint_row["id"]) if complaint_row.get("id") is not None else None,
        "status": complaint_row.get("status") or "submitted",
        "priority": complaint_row.get("priority") or "medium",
        "category": complaint_row.get("category"),
        "language_code": complaint_row.get("language_code") or "en",
        "description": complaint_row.get("description") or "",
        "is_anonymous": is_anonymous,
        "passenger": {
            "reporter_user_id": int(complaint_row["reporter_user_id"])
            if complaint_row.get("reporter_user_id") is not None
            else None,
            "full_name": "Anonymous" if is_anonymous else complaint_row.get("reporter_name"),
            "phone": None if is_anonymous else complaint_row.get("reporter_phone"),
            "email": None if is_anonymous else complaint_row.get("reporter_email"),
        },
        "bus_details": {
            "bus_operator": (routing_row or {}).get("bus_operator") or complaint_row.get("bus_operator"),
            "route_number": complaint_row.get("route_number"),
            "bus_registration": complaint_row.get("bus_registration"),
        },
        "incident_location": {
            "district": complaint_row.get("district"),
            "town_area": complaint_row.get("town_area"),
            "boarding_stop": complaint_row.get("boarding_stop"),
            "latitude": float(complaint_row["latitude"]) if complaint_row.get("latitude") is not None else None,
            "longitude": float(complaint_row["longitude"]) if complaint_row.get("longitude") is not None else None,
            "location_source": complaint_row.get("location_source") or "manual",
        },
        "incident_time": _iso_utc(complaint_row.get("incident_time")),
        "submitted_at": _iso_utc(complaint_row.get("created_at")),
        "updated_at": _iso_utc(complaint_row.get("updated_at") or complaint_row.get("created_at")),
        "evidence": [
            {
                "evidence_id": int(e["id"]) if e.get("id") is not None else None,
                "file_name": e.get("file_name"),
                "file_type": e.get("file_type"),
                "media_kind": e.get("media_kind"),
                "file_size_bytes": int(e.get("file_size_bytes") or 0),
                "scan_status": e.get("scan_status") or "clean",
                "uploaded_at": _iso_utc(e.get("uploaded_at")),
            }
            for e in (evidence_rows or [])
        ],
        "department_routing": {
            "bus_operator": (routing_row or {}).get("bus_operator"),
            "department_code": (routing_row or {}).get("department_code"),
            "department_name": (routing_row or {}).get("department_name"),
            "authority_office": (routing_row or {}).get("authority_office"),
            "official_channels": official_channels,
            "external_integration_available": bool((routing_row or {}).get("external_integration_available")),
        },
        "external_grievance": {
            "confirmed": bool((routing_row or {}).get("external_submission_confirmed")),
            "channel": (routing_row or {}).get("external_channel"),
            "external_reference_number": (routing_row or {}).get("external_reference_number"),
            "notes": (routing_row or {}).get("external_notes"),
            "confirmed_at": _iso_utc((routing_row or {}).get("external_confirmed_at")),
        },
        "officer_assignment": {
            "assigned_officer_id": int(complaint_row["assigned_officer_id"])
            if complaint_row.get("assigned_officer_id") is not None
            else None,
            "assigned_officer_name": (assigned_officer or {}).get("full_name")
            or complaint_row.get("assigned_officer_name"),
            "assigned_officer_depot": (assigned_officer or {}).get("depot_code")
            or complaint_row.get("assigned_officer_depot"),
            "assigned_at": _iso_utc(complaint_row.get("assigned_at")),
            "officer_accepted_at": _iso_utc(complaint_row.get("officer_accepted_at")),
            "investigation_findings": complaint_row.get("investigation_findings"),
            "action_taken_summary": complaint_row.get("action_taken_summary"),
            "closure_reason": complaint_row.get("closure_reason"),
        },
        "escalation": {
            "is_escalated": bool((routing_row or {}).get("escalated_at")),
            "escalated_at": _iso_utc((routing_row or {}).get("escalated_at")),
            "escalation_reason": (routing_row or {}).get("escalation_reason"),
        },
        "timeline": [
            {
                "previous_status": t.get("previous_status"),
                "new_status": t.get("new_status"),
                "entry_kind": t.get("entry_kind") or "status_update",
                "remarks": t.get("remarks"),
                "is_internal": bool(t.get("is_internal")),
                "created_at": _iso_utc(t.get("created_at")),
            }
            for t in (timeline_rows or [])
        ],
        "mongo_synced_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
    }


def upsert_complaint_document(document: dict) -> bool:
    """Persist or update a complaint document in MongoDB keyed uniquely by tracking_code."""
    if not document or not document.get("tracking_code"):
        return False
    db = get_mongo_database()
    if db is None:
        return False
    try:
        coll = db["complaints"]
        coll.create_index("tracking_code", unique=True)
        coll.update_one(
            {"tracking_code": document["tracking_code"]},
            {"$set": document},
            upsert=True,
        )
        return True
    except PyMongoError as exc:
        logger.warning("MongoDB sync skipped for %s: %s", document.get("tracking_code"), exc)
        return False
    except Exception as exc:
        logger.warning("Unexpected MongoDB error for %s: %s", document.get("tracking_code"), exc)
        return False


def get_mongo_complaint(tracking_code: str) -> dict | None:
    """Fetch complaint document directly from MongoDB by tracking code (excludes ObjectId)."""
    db = get_mongo_database()
    if db is None:
        return None
    try:
        return db["complaints"].find_one({"tracking_code": tracking_code.strip().upper()}, {"_id": 0})
    except Exception as exc:
        logger.warning("MongoDB read failed for %s: %s", tracking_code, exc)
        return None
