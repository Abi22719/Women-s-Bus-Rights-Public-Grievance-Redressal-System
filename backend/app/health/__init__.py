"""Health blueprint package."""

from app.health.routes import db_health_root_bp, health_bp

__all__ = ["db_health_root_bp", "health_bp"]
