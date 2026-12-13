"""Flask application factory for the Women's Bus Rights Portal API."""

import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import secrets
from flask import Flask, request
from flask_cors import CORS
from werkzeug.middleware.proxy_fix import ProxyFix
from app.config import get_config, validate_production_config
from app.errors import AuthorizationError, register_error_handlers


def _configure_logging(app: Flask) -> None:
    if app.config.get("TESTING"):
        return
    level_name = str(app.config.get("LOG_LEVEL", "INFO")).upper()
    level = getattr(logging, level_name, logging.INFO)
    app.logger.setLevel(level)

    log_dir = app.config.get("LOG_DIR")
    if log_dir:
        try:
            path = Path(log_dir)
            path.mkdir(parents=True, exist_ok=True)
            log_file = path / "wbr_api.log"
            has_file_handler = any(
                isinstance(h, RotatingFileHandler) and Path(h.baseFilename) == log_file
                for h in app.logger.handlers
            )
            if not has_file_handler:
                file_handler = RotatingFileHandler(
                    log_file,
                    maxBytes=5 * 1024 * 1024,
                    backupCount=5,
                    encoding="utf-8",
                )
                file_handler.setLevel(level)
                file_handler.setFormatter(
                    logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s")
                )
                app.logger.addHandler(file_handler)
        except OSError:
            pass


def create_app(env_name: str | None = None) -> Flask:
    resolved_env = (env_name or os.getenv("FLASK_ENV", "development")).lower()
    app = Flask(__name__)
    cfg = get_config(resolved_env)
    app.config.from_object(cfg)

    for env_key in ("SECRET_KEY", "JWT_SECRET_KEY"):
        if env_key in os.environ:
            app.config[env_key] = os.environ[env_key]

    if resolved_env == "production":
        validate_production_config(app.config)

    proxy_count = int(app.config.get("TRUST_PROXY_COUNT", 0))
    if proxy_count > 0:
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=proxy_count, x_proto=proxy_count, x_host=proxy_count)

    _configure_logging(app)
    app.json.ensure_ascii = False

    CORS(
        app,
        resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
        supports_credentials=True,
    )

    from app.health import db_health_root_bp, health_bp
    from app.auth import auth_bp
    from app.complaints import complaints_bp
    from app.passenger import passenger_bp
    from app.officer import officer_bp
    from app.admin import admin_bp
    from app.ai import ai_bp
    from app.voice import voice_bp
    from app.evidence import evidence_bp
    from app.locations import locations_bp
    from app.analytics import analytics_bp
    from app.notifications import notifications_bp
    from app.routing import routing_bp

    app.register_blueprint(db_health_root_bp)
    app.register_blueprint(health_bp)
    app.register_blueprint(auth_bp)
    app.register_blueprint(complaints_bp)
    app.register_blueprint(passenger_bp)
    app.register_blueprint(officer_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(ai_bp)
    app.register_blueprint(voice_bp)
    app.register_blueprint(evidence_bp)
    app.register_blueprint(locations_bp)
    app.register_blueprint(analytics_bp)
    app.register_blueprint(notifications_bp)
    app.register_blueprint(routing_bp)

    register_error_handlers(app)

    @app.before_request
    def enforce_csrf_on_cookie_mutations():
        if not app.config.get("CSRF_ENABLED"):
            return None
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return None
        if not request.path.startswith("/api/"):
            return None
        # Bearer-authenticated requests are immune to browser cookie CSRF
        auth_header = (request.headers.get("Authorization") or "").strip()
        if auth_header.startswith("Bearer "):
            return None
        # Only enforce CSRF token verification when a session cookie is actually presented
        session_cookie = request.cookies.get(app.config.get("AUTH_COOKIE_NAME", "wbr_session"))
        if not session_cookie:
            return None
        csrf_cookie = (request.cookies.get(app.config.get("CSRF_COOKIE_NAME", "wbr_csrf")) or "").strip()
        csrf_header = (request.headers.get("X-CSRF-Token") or "").strip()
        if not csrf_cookie or not csrf_header or not secrets.compare_digest(csrf_cookie, csrf_header):
            raise AuthorizationError("Missing or invalid CSRF security token.")
        return None

    @app.after_request
    def add_security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(self), geolocation=(self)")
        response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
        if app.config.get("HSTS_ENABLED"):
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        if request.path.startswith("/api/v1/auth"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/")
    def index():
        return {
            "service": "Women's Bus Rights Portal API",
            "version": "1.0.0-foundation",
            "health_endpoint": "/api/v1/health",
        }

    return app
