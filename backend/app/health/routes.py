"""Health, readiness, and shared domain metadata blueprint."""

import json
from flask import Blueprint, current_app
from app.common.responses import success_response
from app.database import check_db_health, check_mongo_health

health_bp = Blueprint("health", __name__, url_prefix="/api/v1")
db_health_root_bp = Blueprint("db_health_root", __name__, url_prefix="/api")


def _sanitize_db_status(db_status: dict) -> dict:
    """Redact internal host/port and raw driver exception details in production mode."""
    if current_app.config.get("DEBUG") or current_app.config.get("TESTING"):
        return db_status
    sanitized = {
        "connected": bool(db_status.get("connected")),
        "latency_ms": db_status.get("latency_ms"),
    }
    if not sanitized["connected"]:
        sanitized["error"] = {"code": "DATABASE_UNAVAILABLE"}
    return sanitized


def _sanitize_database_health(db_status: dict) -> dict:
    """Return safe database health diagnostics without exposing host, port, credentials, or secrets."""
    connected = bool(db_status.get("connected"))
    sanitized = {
        "connected": connected,
        "status": "connected" if connected else "disconnected",
        "database_type": db_status.get("database_type") or "MySQL",
        "available": bool(db_status.get("available", connected)),
        "latency_ms": db_status.get("latency_ms"),
        "last_successful_check": db_status.get("last_successful_check"),
    }
    if connected and db_status.get("database"):
        sanitized["database"] = db_status["database"]
    if not connected:
        raw_err = db_status.get("error") or {}
        sanitized["error"] = {
            "code": raw_err.get("code") or "DATABASE_UNAVAILABLE",
            "message": raw_err.get("message") or "Database service is currently unavailable.",
        }
    return sanitized


@health_bp.get("/health")
def get_health():
    db_status = check_db_health()
    connected = bool(db_status.get("connected"))
    overall = "healthy" if connected else "degraded"
    return success_response(
        data={
            "service": "women-bus-rights-api",
            "status": overall,
            "database": _sanitize_db_status(db_status),
            "mongodb": check_mongo_health(),
            "modules": [
                "auth",
                "complaints",
                "routing",
                "passenger",
                "officer",
                "admin",
                "evidence",
                "locations",
                "analytics",
                "notifications",
                "ai",
                "voice",
            ],
        },
        message="API service is running." if connected else "API running in degraded mode (database unavailable).",
        status_code=200,
    )


@health_bp.get("/health/ready")
def get_readiness():
    """Strict readiness probe returning HTTP 503 when MySQL database is unreachable."""
    db_status = check_db_health()
    connected = bool(db_status.get("connected"))
    status_code = 200 if connected else 503
    return success_response(
        data={
            "service": "women-bus-rights-api",
            "ready": connected,
            "database": _sanitize_db_status(db_status),
        },
        message="Service is ready." if connected else "Service unavailable: database check failed.",
        status_code=status_code,
    )


def _database_health_response():
    db_status = check_db_health()
    sanitized = _sanitize_database_health(db_status)
    connected = sanitized["connected"]
    return success_response(
        data=sanitized,
        message=(
            "Database connection verified."
            if connected
            else (sanitized.get("error") or {}).get("message", "Database service is currently unavailable.")
        ),
        status_code=200 if connected else 503,
    )


@db_health_root_bp.get("/health/database")
def get_database_health_root():
    """Verify live database connectivity without exposing credentials or connection strings."""
    return _database_health_response()


@health_bp.get("/health/database")
def get_database_health_v1():
    """Versioned alias for live database connectivity health monitoring."""
    return _database_health_response()


@health_bp.get("/meta/domain")
def get_domain_metadata():
    domain_path = current_app.config["SHARED_DOMAIN_PATH"]
    with open(domain_path, "r", encoding="utf-8") as fh:
        domain_data = json.load(fh)
    return success_response(data=domain_data, message="Shared domain constants loaded.")
