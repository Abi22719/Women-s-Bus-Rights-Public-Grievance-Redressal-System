"""Authentication and role-based access control decorators."""

from datetime import datetime
from functools import wraps
from flask import current_app, g, request
from app.auth.security import verify_signed_token
from app.database import query_one
from app.errors import AuthenticationError, AuthorizationError


def extract_raw_token() -> str | None:
    """Read signed session token from Authorization Bearer header or HttpOnly session cookie."""
    auth_header = request.headers.get("Authorization", "").strip()
    if auth_header.startswith("Bearer "):
        token = auth_header.removeprefix("Bearer ").strip()
        if token:
            return token

    cookie_name = current_app.config.get("AUTH_COOKIE_NAME", "wbr_session")
    cookie_token = (request.cookies.get(cookie_name) or "").strip()
    return cookie_token or None


def _extract_request_actor() -> dict | None:
    """Cryptographically verify session token and validate active session & user in MySQL."""
    raw_token = extract_raw_token()
    if not raw_token:
        return None

    payload = verify_signed_token(raw_token)
    if not payload:
        return None

    user_id = int(payload["sub"])
    token_jti = payload["jti"]

    session_row = query_one(
        "SELECT s.id, s.expires_at, s.revoked_at, "
        "u.id AS user_id, u.full_name, u.email, u.phone, u.role, u.preferred_language, u.phone_verified, u.is_active "
        "FROM user_sessions s "
        "JOIN users u ON u.id = s.user_id "
        "WHERE s.token_jti = %s AND s.user_id = %s "
        "LIMIT 1",
        (token_jti, user_id),
    )

    if not session_row:
        return None
    if session_row.get("revoked_at") is not None:
        return None
    if not session_row.get("is_active"):
        return None

    expires_at = session_row.get("expires_at")
    if expires_at is not None and expires_at <= datetime.utcnow():
        return None

    return {
        "authenticated": True,
        "user_id": int(session_row["user_id"]),
        "full_name": session_row["full_name"],
        "email": session_row.get("email"),
        "phone": session_row.get("phone"),
        "role": session_row["role"],
        "preferred_language": session_row.get("preferred_language", "en"),
        "phone_verified": bool(session_row.get("phone_verified")),
        "token_jti": token_jti,
    }


def require_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        actor = _extract_request_actor()
        if actor is None:
            raise AuthenticationError("Valid authentication session is required.")
        g.current_actor = actor
        return fn(*args, **kwargs)

    return wrapper


def require_roles(*allowed_roles: str):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            actor = _extract_request_actor()
            if actor is None:
                raise AuthenticationError("Valid authentication session is required.")
            if actor["role"] not in allowed_roles:
                raise AuthorizationError(
                    f"Role '{actor['role']}' is not permitted to access this resource."
                )
            g.current_actor = actor
            return fn(*args, **kwargs)

        return wrapper

    return decorator
