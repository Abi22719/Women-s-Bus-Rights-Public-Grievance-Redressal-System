"""Application configuration loaded from environment variables."""

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BASE_DIR.parent

load_dotenv(BASE_DIR / ".env")
load_dotenv(PROJECT_ROOT / ".env")


def _as_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


class BaseConfig:
    SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-key-change-in-production")
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "dev-jwt-secret-change-in-production")
    JSON_AS_ASCII = False
    JSON_SORT_KEYS = False

    FLASK_HOST = os.getenv("FLASK_HOST", "127.0.0.1")
    FLASK_PORT = int(os.getenv("FLASK_PORT", "5000"))

    CORS_ORIGINS = [
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
        if origin.strip()
    ]

    DB_HOST = os.getenv("DB_HOST", "127.0.0.1")
    DB_PORT = int(os.getenv("DB_PORT", "3306"))
    DB_USER = os.getenv("DB_USER", "root")
    DB_PASSWORD = os.getenv("DB_PASSWORD", "")
    DB_NAME = os.getenv("DB_NAME", "women_bus_rights")
    DB_CHARSET = os.getenv("DB_CHARSET", "utf8mb4")
    DB_CONNECT_TIMEOUT = int(os.getenv("DB_CONNECT_TIMEOUT", "5"))
    DB_READ_TIMEOUT = int(os.getenv("DB_READ_TIMEOUT", "10"))
    DB_WRITE_TIMEOUT = int(os.getenv("DB_WRITE_TIMEOUT", "10"))
    MONGO_ENABLED = _as_bool(os.getenv("MONGO_ENABLED"), default=True)
    MONGO_URI = os.getenv("MONGO_URI", "mongodb://127.0.0.1:27017")
    MONGO_DB_NAME = os.getenv("MONGO_DB_NAME", "women_bus_rights")
    MONGO_TIMEOUT_MS = int(os.getenv("MONGO_TIMEOUT_MS", "2000"))

    # Authentication & Cookie Security
    AUTH_COOKIE_NAME = os.getenv("AUTH_COOKIE_NAME", "wbr_session")
    CSRF_COOKIE_NAME = os.getenv("CSRF_COOKIE_NAME", "wbr_csrf")
    CSRF_ENABLED = _as_bool(os.getenv("CSRF_ENABLED"), default=False)
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = os.getenv("SESSION_COOKIE_SAMESITE", "Lax")
    SESSION_COOKIE_SECURE = _as_bool(os.getenv("SESSION_COOKIE_SECURE"), default=False)
    AUTH_TOKEN_TTL_HOURS = int(os.getenv("AUTH_TOKEN_TTL_HOURS", "12"))
    AUTH_REMEMBER_TTL_DAYS = int(os.getenv("AUTH_REMEMBER_TTL_DAYS", "14"))
    PASSWORD_RESET_TTL_MINUTES = int(os.getenv("PASSWORD_RESET_TTL_MINUTES", "30"))
    OTP_TTL_MINUTES = int(os.getenv("OTP_TTL_MINUTES", "10"))
    OTP_MAX_ATTEMPTS = int(os.getenv("OTP_MAX_ATTEMPTS", "5"))
    OTP_RATE_LIMIT_MAX = int(os.getenv("OTP_RATE_LIMIT_MAX", "5"))
    OTP_RATE_LIMIT_WINDOW_SEC = int(os.getenv("OTP_RATE_LIMIT_WINDOW_SEC", "600"))
    OTP_RESEND_COOLDOWN_SEC = int(os.getenv("OTP_RESEND_COOLDOWN_SEC", "30"))
    REQUIRE_OTP_FOR_REGISTRATION = _as_bool(os.getenv("REQUIRE_OTP_FOR_REGISTRATION"), default=True)
    ALLOW_DEV_OTP_PREVIEW = _as_bool(os.getenv("ALLOW_DEV_OTP_PREVIEW"), default=False)
    LOGIN_RATE_LIMIT_MAX = int(os.getenv("LOGIN_RATE_LIMIT_MAX", "5"))
    LOGIN_RATE_LIMIT_WINDOW_SEC = int(os.getenv("LOGIN_RATE_LIMIT_WINDOW_SEC", "900"))
    PUBLIC_RATE_LIMIT_MAX = int(os.getenv("PUBLIC_RATE_LIMIT_MAX", "30"))
    PUBLIC_RATE_LIMIT_WINDOW_SEC = int(os.getenv("PUBLIC_RATE_LIMIT_WINDOW_SEC", "60"))
    ALLOW_DEV_RESET_PREVIEW = _as_bool(os.getenv("ALLOW_DEV_RESET_PREVIEW"), default=False)
    TRUST_PROXY_COUNT = int(os.getenv("TRUST_PROXY_COUNT", "0"))
    HSTS_ENABLED = _as_bool(os.getenv("HSTS_ENABLED"), default=False)
    LOG_DIR = os.getenv("LOG_DIR", str(BASE_DIR / "logs"))
    LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO")
    MAX_CONTENT_LENGTH = int(os.getenv("MAX_CONTENT_LENGTH_MB", "30")) * 1024 * 1024

    AI_PROVIDER = os.getenv("AI_PROVIDER", "local_rules")
    AI_MODEL_NAME = os.getenv("AI_MODEL_NAME", "triage-baseline-v1")
    VOICE_DEFAULT_LANG = os.getenv("VOICE_DEFAULT_LANG", "ta-IN")
    VOICE_STT_PROVIDER = os.getenv("VOICE_STT_PROVIDER", "sarvam")
    VOICE_WHISPER_URL = os.getenv("VOICE_WHISPER_URL", "")
    SARVAM_API_KEY = os.getenv("SARVAM_API_KEY", "").strip()
    SARVAM_STT_MODEL = os.getenv("SARVAM_STT_MODEL", "saaras:v4").strip()
    SARVAM_STT_MODE = os.getenv("SARVAM_STT_MODE", "transcribe").strip()
    SARVAM_TRANSLATE_MODEL = os.getenv("SARVAM_TRANSLATE_MODEL", "mayura:v1").strip()
    SARVAM_TTS_MODEL = os.getenv("SARVAM_TTS_MODEL", "bulbul:v3").strip()
    SARVAM_TTS_SPEAKER_TA = os.getenv("SARVAM_TTS_SPEAKER_TA", "kavitha").strip()
    SARVAM_TTS_SPEAKER_EN = os.getenv("SARVAM_TTS_SPEAKER_EN", "simran").strip()
    SARVAM_TIMEOUT_SEC = int(os.getenv("SARVAM_TIMEOUT_SEC", "25"))
    SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip().removesuffix("/rest/v1/").removesuffix("/rest/v1").rstrip("/")
    SUPABASE_PUBLISHABLE_KEY = os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip()

    SHARED_DOMAIN_PATH = PROJECT_ROOT / "shared" / "constants" / "domain.json"
    UPLOAD_FOLDER = Path(os.getenv("UPLOAD_FOLDER", str(PROJECT_ROOT / "private_storage" / "evidence")))
    MAX_EVIDENCE_FILES = int(os.getenv("MAX_EVIDENCE_FILES", "5"))
    MAX_EVIDENCE_FILE_MB = int(os.getenv("MAX_EVIDENCE_FILE_MB", "25"))
    MAX_PHOTO_FILE_MB = int(os.getenv("MAX_PHOTO_FILE_MB", "10"))
    MAX_VIDEO_FILE_MB = int(os.getenv("MAX_VIDEO_FILE_MB", "25"))
    MAX_AUDIO_FILE_MB = int(os.getenv("MAX_AUDIO_FILE_MB", "15"))
    EVIDENCE_SCANNER_MODE = os.getenv("EVIDENCE_SCANNER_MODE", "builtin")

    # Module 16: Notification Channel Providers (optional Email/SMS; graceful fallback if unconfigured)
    EMAIL_PROVIDER = os.getenv("EMAIL_PROVIDER", "disabled")
    SMTP_HOST = os.getenv("SMTP_HOST", "")
    SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USER = os.getenv("SMTP_USER", "")
    SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
    SMTP_FROM = os.getenv("SMTP_FROM", "noreply@womenbusrights.org")
    SMS_PROVIDER = os.getenv("SMS_PROVIDER", "disabled")
    SMS_WEBHOOK_URL = os.getenv("SMS_WEBHOOK_URL", "")
    SMS_API_KEY = os.getenv("SMS_API_KEY", "")


class DevelopmentConfig(BaseConfig):
    DEBUG = True
    TESTING = False
    SESSION_COOKIE_SECURE = _as_bool(os.getenv("SESSION_COOKIE_SECURE"), default=False)
    CSRF_ENABLED = _as_bool(os.getenv("CSRF_ENABLED"), default=True)
    ALLOW_DEV_RESET_PREVIEW = _as_bool(os.getenv("ALLOW_DEV_RESET_PREVIEW"), default=True)
    ALLOW_DEV_OTP_PREVIEW = _as_bool(os.getenv("ALLOW_DEV_OTP_PREVIEW"), default=True)
    REQUIRE_OTP_FOR_REGISTRATION = _as_bool(os.getenv("REQUIRE_OTP_FOR_REGISTRATION"), default=True)


class TestingConfig(BaseConfig):
    DEBUG = False
    TESTING = True
    MONGO_ENABLED = _as_bool(os.getenv("MONGO_ENABLED"), default=False)
    SESSION_COOKIE_SECURE = False
    ALLOW_DEV_RESET_PREVIEW = True
    ALLOW_DEV_OTP_PREVIEW = True
    REQUIRE_OTP_FOR_REGISTRATION = False
    OTP_RESEND_COOLDOWN_SEC = 0


class ProductionConfig(BaseConfig):
    DEBUG = False
    TESTING = False
    SESSION_COOKIE_SECURE = True
    SESSION_COOKIE_SAMESITE = "Strict"
    CSRF_ENABLED = _as_bool(os.getenv("CSRF_ENABLED"), default=True)
    HSTS_ENABLED = _as_bool(os.getenv("HSTS_ENABLED"), default=True)
    TRUST_PROXY_COUNT = int(os.getenv("TRUST_PROXY_COUNT", "1"))
    ALLOW_DEV_RESET_PREVIEW = False
    ALLOW_DEV_OTP_PREVIEW = False
    REQUIRE_OTP_FOR_REGISTRATION = True


INSECURE_PLACEHOLDER_PREFIXES = (
    "dev-",
    "replace-with",
    "changeme",
    "change-me",
)


def validate_production_config(app_config) -> None:
    """Fail closed in production if weak secrets or dev OTP/reset previews are enabled."""
    for key_name in ("SECRET_KEY", "JWT_SECRET_KEY"):
        val = (app_config.get(key_name) or "").strip()
        lower_val = val.lower()
        if len(val) < 24 or any(lower_val.startswith(prefix) for prefix in INSECURE_PLACEHOLDER_PREFIXES):
            raise RuntimeError(
                f"Production configuration rejected: {key_name} must be a unique secret of at least 24 characters."
            )
    if app_config.get("ALLOW_DEV_OTP_PREVIEW") or app_config.get("ALLOW_DEV_RESET_PREVIEW"):
        raise RuntimeError("Production configuration rejected: development OTP/reset previews must remain disabled.")


CONFIG_MAP = {
    "development": DevelopmentConfig,
    "testing": TestingConfig,
    "production": ProductionConfig,
}


def get_config(env_name: str | None = None):
    key = (env_name or os.getenv("FLASK_ENV", "development")).lower()
    return CONFIG_MAP.get(key, DevelopmentConfig)
