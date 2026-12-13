"""Password hashing, input validation, signed session tokens, and rate limiting."""

from collections import defaultdict, deque
import hashlib
import re
import secrets
from threading import Lock
import time
from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from flask import current_app
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash

EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
INDIAN_MOBILE_REGEX = re.compile(r"^[6-9]\d{9}$")
INTL_MOBILE_REGEX = re.compile(r"^\d{10,15}$")

_ARGON2_HASHER = PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
    type=Type.ID,
)

# Used when a login identifier is not found so timing stays close to a real Argon2id check
DUMMY_PASSWORD_HASH = _ARGON2_HASHER.hash("dummy-timing-guard-P@ss1!")


def hash_password(password: str) -> str:
    """Hash user password with Argon2id."""
    return _ARGON2_HASHER.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    """Verify Argon2id password hashes and legacy scrypt/pbkdf2 hashes transparently."""
    if not password_hash or not password:
        return False
    if password_hash.startswith("$argon2"):
        try:
            return bool(_ARGON2_HASHER.verify(password_hash, password))
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return False
    return check_password_hash(password_hash, password)


def needs_password_rehash(password_hash: str) -> bool:
    """Return True when a hash is non-Argon2id legacy format or uses outdated Argon2 parameters."""
    if not password_hash or not password_hash.startswith("$argon2id$"):
        return True
    try:
        return bool(_ARGON2_HASHER.check_needs_rehash(password_hash))
    except InvalidHashError:
        return True


def normalize_phone(raw_phone: str) -> str:
    """Normalize mobile input by stripping whitespace, punctuation, and leading +91/0091/0."""
    cleaned = re.sub(r"[\s\-()]+", "", (raw_phone or "").strip())
    if cleaned.startswith("+91") and len(cleaned) == 13:
        cleaned = cleaned[3:]
    elif cleaned.startswith("0091") and len(cleaned) == 14:
        cleaned = cleaned[4:]
    elif cleaned.startswith("91") and len(cleaned) == 12:
        cleaned = cleaned[2:]
    elif cleaned.startswith("0") and len(cleaned) == 11:
        cleaned = cleaned[1:]
    return cleaned.lstrip("+")


def is_valid_phone(normalized_phone: str) -> bool:
    return bool(INDIAN_MOBILE_REGEX.match(normalized_phone) or INTL_MOBILE_REGEX.match(normalized_phone))


def is_valid_email(email: str) -> bool:
    return bool(EMAIL_REGEX.match((email or "").strip()))


def validate_password_strength(password: str) -> list[dict]:
    """Enforce strong password rules and return structured validation error details."""
    issues = []
    if len(password) < 8:
        issues.append({"field": "password", "code": "PASSWORD_TOO_SHORT", "message": "Password must be at least 8 characters."})
    if not re.search(r"[a-z]", password):
        issues.append({"field": "password", "code": "PASSWORD_LOWERCASE", "message": "Password must include a lowercase letter."})
    if not re.search(r"[A-Z]", password):
        issues.append({"field": "password", "code": "PASSWORD_UPPERCASE", "message": "Password must include an uppercase letter."})
    if not re.search(r"\d", password):
        issues.append({"field": "password", "code": "PASSWORD_DIGIT", "message": "Password must include a number."})
    if not re.search(r"[^A-Za-z0-9]", password):
        issues.append({"field": "password", "code": "PASSWORD_SPECIAL", "message": "Password must include a special character."})
    return issues


def _get_serializer() -> URLSafeTimedSerializer:
    secret = current_app.config.get("JWT_SECRET_KEY") or current_app.config["SECRET_KEY"]
    return URLSafeTimedSerializer(secret_key=secret, salt="wbr-auth-session-v1")


def issue_signed_token(user_id: int, role: str, jti: str, remember_me: bool = False) -> str:
    serializer = _get_serializer()
    return serializer.dumps(
        {
            "sub": int(user_id),
            "role": role,
            "jti": jti,
            "rem": bool(remember_me),
        }
    )


def verify_signed_token(token: str, max_age_seconds: int | None = None) -> dict | None:
    if not token:
        return None
    serializer = _get_serializer()
    if max_age_seconds is None:
        max_age_seconds = int(current_app.config.get("AUTH_REMEMBER_TTL_DAYS", 14)) * 86400
    try:
        payload = serializer.loads(token, max_age=max_age_seconds)
        if not isinstance(payload, dict) or "sub" not in payload or "jti" not in payload:
            return None
        return payload
    except (BadSignature, SignatureExpired):
        return None


def generate_token_jti() -> str:
    return secrets.token_hex(24)


def generate_csrf_token() -> str:
    return secrets.token_urlsafe(24)


def generate_reset_token() -> str:
    return secrets.token_urlsafe(32)


def hash_reset_token(raw_token: str) -> str:
    return hashlib.sha256((raw_token or "").encode("utf-8")).hexdigest()


def generate_otp_code() -> str:
    return f"{secrets.randbelow(900000) + 100000}"


def mask_phone(phone: str) -> str:
    cleaned = (phone or "").strip()
    if len(cleaned) <= 4:
        return "****"
    return ("*" * (len(cleaned) - 4)) + cleaned[-4:]


class SlidingWindowRateLimiter:
    """Thread-safe sliding-window rate limiter for login and password reset endpoints."""

    def __init__(self):
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def _prune(self, bucket: deque[float], window_seconds: int, now: float) -> None:
        cutoff = now - window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def is_limited(self, key: str, max_attempts: int, window_seconds: int) -> tuple[bool, int]:
        now = time.monotonic()
        with self._lock:
            bucket = self._buckets[key]
            self._prune(bucket, window_seconds, now)
            if len(bucket) >= max_attempts:
                retry_after = max(1, int(window_seconds - (now - bucket[0])))
                return True, retry_after
            return False, 0

    def record_failure(self, key: str, window_seconds: int) -> None:
        now = time.monotonic()
        with self._lock:
            bucket = self._buckets[key]
            self._prune(bucket, window_seconds, now)
            bucket.append(now)

    def clear(self, key: str) -> None:
        with self._lock:
            self._buckets.pop(key, None)

    def reset_all(self) -> None:
        with self._lock:
            self._buckets.clear()


auth_rate_limiter = SlidingWindowRateLimiter()
