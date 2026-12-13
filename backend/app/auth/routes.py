"""Secure authentication blueprint (registration, login, logout, session, password reset)."""

from datetime import datetime, timedelta
import json
import secrets
from urllib.error import HTTPError as UrlHTTPError, URLError
from urllib.request import Request as UrlRequest, urlopen
from flask import Blueprint, current_app, g, make_response, request
from app.auth.security import (
    DUMMY_PASSWORD_HASH,
    auth_rate_limiter,
    generate_csrf_token,
    generate_otp_code,
    generate_reset_token,
    generate_token_jti,
    hash_password,
    hash_reset_token,
    is_valid_email,
    is_valid_phone,
    issue_signed_token,
    mask_phone,
    needs_password_rehash,
    normalize_phone,
    validate_password_strength,
    verify_password,
)
from app.common.audit import record_audit_log
from app.common.decorators import _extract_request_actor, require_auth
from app.common.responses import success_response
from app.database import execute_write, query_one
from app.errors import (
    APIError,
    AuthenticationError,
    AuthorizationError,
    ConflictError,
    DatabaseError,
    NotFoundError,
    RateLimitError,
    ValidationError,
)
from app.notifications.providers import send_email_notification, send_sms_notification

auth_bp = Blueprint("auth", __name__, url_prefix="/api/v1/auth")

VALID_LANGUAGES = {"en", "ta"}


def _client_ip() -> str:
    forwarded = (request.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
    return forwarded or request.remote_addr or "unknown"


def _set_auth_cookie(response, token: str, ttl_seconds: int) -> None:
    response.set_cookie(
        key=current_app.config.get("AUTH_COOKIE_NAME", "wbr_session"),
        value=token,
        max_age=ttl_seconds,
        httponly=bool(current_app.config.get("SESSION_COOKIE_HTTPONLY", True)),
        secure=bool(current_app.config.get("SESSION_COOKIE_SECURE", False)),
        samesite=current_app.config.get("SESSION_COOKIE_SAMESITE", "Lax"),
        path="/",
    )
    response.set_cookie(
        key=current_app.config.get("CSRF_COOKIE_NAME", "wbr_csrf"),
        value=generate_csrf_token(),
        max_age=ttl_seconds,
        httponly=False,
        secure=bool(current_app.config.get("SESSION_COOKIE_SECURE", False)),
        samesite=current_app.config.get("SESSION_COOKIE_SAMESITE", "Lax"),
        path="/",
    )


def _clear_auth_cookie(response) -> None:
    response.set_cookie(
        key=current_app.config.get("AUTH_COOKIE_NAME", "wbr_session"),
        value="",
        max_age=0,
        expires=0,
        httponly=bool(current_app.config.get("SESSION_COOKIE_HTTPONLY", True)),
        secure=bool(current_app.config.get("SESSION_COOKIE_SECURE", False)),
        samesite=current_app.config.get("SESSION_COOKIE_SAMESITE", "Lax"),
        path="/",
    )
    response.set_cookie(
        key=current_app.config.get("CSRF_COOKIE_NAME", "wbr_csrf"),
        value="",
        max_age=0,
        expires=0,
        httponly=False,
        secure=bool(current_app.config.get("SESSION_COOKIE_SECURE", False)),
        samesite=current_app.config.get("SESSION_COOKIE_SAMESITE", "Lax"),
        path="/",
    )


def _create_user_session(user_row: dict, remember_me: bool) -> tuple[str, int]:
    jti = generate_token_jti()
    if remember_me:
        ttl_seconds = int(current_app.config.get("AUTH_REMEMBER_TTL_DAYS", 14)) * 86400
    else:
        ttl_seconds = int(current_app.config.get("AUTH_TOKEN_TTL_HOURS", 12)) * 3600

    expires_at = (datetime.utcnow() + timedelta(seconds=ttl_seconds)).strftime("%Y-%m-%d %H:%M:%S")
    execute_write(
        "INSERT INTO user_sessions (user_id, token_jti, remember_me, ip_address, user_agent, expires_at) "
        "VALUES (%s, %s, %s, %s, %s, %s)",
        (
            user_row["id"],
            jti,
            1 if remember_me else 0,
            _client_ip()[:45],
            (request.headers.get("User-Agent") or "")[:255] or None,
            expires_at,
        ),
    )
    token = issue_signed_token(user_row["id"], user_row["role"], jti, remember_me=remember_me)
    return token, ttl_seconds


def _serialize_user(user_row: dict) -> dict:
    return {
        "id": int(user_row["id"]),
        "full_name": user_row["full_name"],
        "email": user_row.get("email"),
        "phone": user_row.get("phone"),
        "role": user_row["role"],
        "preferred_language": user_row.get("preferred_language", "en"),
        "depot_code": user_row.get("depot_code"),
        "phone_verified": bool(user_row.get("phone_verified")),
        "is_active": bool(user_row.get("is_active", 1)),
    }


@auth_bp.get("/status")
def auth_status():
    return success_response(
        data={
            "module": "auth",
            "ready": True,
            "supported_roles": ["citizen", "officer", "admin"],
            "supported_auth_methods": ["password", "mobile_otp"],
            "otp_required_for_registration": bool(
                current_app.config.get("REQUIRE_OTP_FOR_REGISTRATION", True)
            ),
            "password_hashing": "argon2id",
            "rate_limit_max_attempts": int(current_app.config.get("LOGIN_RATE_LIMIT_MAX", 5)),
            "otp_resend_cooldown_sec": int(current_app.config.get("OTP_RESEND_COOLDOWN_SEC", 30)),
        },
        message="Authentication module ready.",
    )


@auth_bp.post("/otp/request")
def request_mobile_otp():
    """Generate and dispatch a 6-digit SMS OTP for mandatory registration, login, or phone verification."""
    body = request.get_json(silent=True) or {}
    raw_phone = (body.get("phone") or body.get("identifier") or "").strip()
    phone = normalize_phone(raw_phone)
    purpose = (body.get("purpose") or "register").strip().lower()

    if purpose not in {"register", "login", "verify"}:
        raise ValidationError("OTP purpose must be register, login, or verify.", details={"field": "purpose"})
    if not raw_phone or not is_valid_phone(phone):
        raise ValidationError(
            "Please enter a valid 10-digit mobile number.",
            details=[{"field": "phone", "code": "INVALID_PHONE", "message": "A valid 10-digit mobile number is required."}],
        )

    client_ip = _client_ip()
    max_req = int(current_app.config.get("OTP_RATE_LIMIT_MAX", 5))
    window_sec = int(current_app.config.get("OTP_RATE_LIMIT_WINDOW_SEC", 600))
    rate_key = f"otp_req:{client_ip}:{phone}"
    limited, retry_after = auth_rate_limiter.is_limited(rate_key, max_req, window_sec)
    if limited:
        raise RateLimitError(
            "Too many OTP requests. Please wait before requesting a new verification code.",
            retry_after=retry_after,
        )

    existing_user = query_one("SELECT id, role, is_active FROM users WHERE phone = %s LIMIT 1", (phone,))
    if purpose == "register" and existing_user:
        raise ConflictError(
            "This mobile number is already registered.",
            details={"field": "phone", "code": "DUPLICATE_PHONE"},
        )
    if purpose == "login":
        if not existing_user:
            raise APIError(
                "Account not registered. Please create an account.",
                status_code=404,
                code="ACCOUNT_NOT_REGISTERED",
            )
        if not existing_user.get("is_active"):
            raise APIError(
                "Account is inactive. Please complete account verification.",
                status_code=403,
                code="ACCOUNT_INACTIVE",
            )
    if purpose == "verify":
        actor = _extract_request_actor()
        if not actor or normalize_phone(actor.get("phone") or "") != phone:
            raise AuthorizationError("You can only request verification OTP for your signed-in mobile number.")

    cooldown_sec = int(current_app.config.get("OTP_RESEND_COOLDOWN_SEC", 30))
    if cooldown_sec > 0:
        cooldown_key = f"otp_cooldown:{phone}:{purpose}"
        cooling_down, cooldown_wait = auth_rate_limiter.is_limited(cooldown_key, 1, cooldown_sec)
        if cooling_down:
            raise RateLimitError(
                f"Please wait {cooldown_wait} seconds before requesting another OTP.",
                retry_after=cooldown_wait,
            )

    auth_rate_limiter.record_failure(rate_key, window_sec)

    raw_otp = generate_otp_code()
    otp_hash = hash_reset_token(raw_otp)
    ttl_min = int(current_app.config.get("OTP_TTL_MINUTES", 10))
    max_attempts = int(current_app.config.get("OTP_MAX_ATTEMPTS", 5))
    expires_at = (datetime.utcnow() + timedelta(minutes=ttl_min)).strftime("%Y-%m-%d %H:%M:%S")

    execute_write(
        "UPDATE otp_verifications SET consumed_at = UTC_TIMESTAMP "
        "WHERE phone = %s AND purpose = %s AND consumed_at IS NULL",
        (phone, purpose),
    )
    otp_row_id = execute_write(
        "INSERT INTO otp_verifications (phone, purpose, otp_hash, max_attempts, expires_at) "
        "VALUES (%s, %s, %s, %s, %s)",
        (phone, purpose, otp_hash, max_attempts, expires_at),
    )

    sms_result = send_sms_notification(
        phone,
        f"Women's Bus Rights Portal verification code: {raw_otp}. Valid for {ttl_min} minutes.",
    )
    if not current_app.config.get("ALLOW_DEV_OTP_PREVIEW") and sms_result.get("status") != "delivered":
        execute_write("UPDATE otp_verifications SET consumed_at = UTC_TIMESTAMP WHERE id = %s", (otp_row_id,))
        current_app.logger.error("OTP SMS delivery failed (%s) for %s", sms_result.get("status"), mask_phone(phone))
        raise APIError(
            "OTP delivery service is currently unavailable. Please try again later.",
            status_code=503,
            code="OTP_DELIVERY_UNAVAILABLE",
        )

    if cooldown_sec > 0:
        auth_rate_limiter.record_failure(f"otp_cooldown:{phone}:{purpose}", cooldown_sec)
    try:
        record_audit_log(
            None,
            existing_user["id"] if existing_user else None,
            "OTP_REQUESTED",
            "otp_verification",
            mask_phone(phone),
            f"OTP requested for {purpose} ({mask_phone(phone)})",
            {"purpose": purpose, "sms_status": sms_result.get("status")},
        )
    except DatabaseError:
        pass

    data_payload = {
        "accepted": True,
        "purpose": purpose,
        "phone_masked": mask_phone(phone),
        "expires_in_seconds": ttl_min * 60,
        "delivery_status": sms_result.get("status", "skipped_unconfigured"),
    }
    if current_app.config.get("ALLOW_DEV_OTP_PREVIEW"):
        data_payload["dev_otp_preview"] = raw_otp

    return success_response(
        data=data_payload,
        message="6-digit OTP verification code sent to your mobile number.",
        status_code=200,
    )


@auth_bp.post("/otp/verify")
def verify_mobile_otp():
    """Verify a 6-digit mobile OTP for registration token issuance, account verification, or OTP login."""
    body = request.get_json(silent=True) or {}
    raw_phone = (body.get("phone") or body.get("identifier") or "").strip()
    phone = normalize_phone(raw_phone)
    otp = (body.get("otp") or "").strip()
    purpose = (body.get("purpose") or "register").strip().lower()
    remember_me = bool(body.get("remember_me"))

    if purpose not in {"register", "login", "verify"}:
        raise ValidationError("OTP purpose must be register, login, or verify.", details={"field": "purpose"})
    if not raw_phone or not is_valid_phone(phone):
        raise ValidationError("Valid mobile number is required.", details=[{"field": "phone", "code": "INVALID_PHONE", "message": "Valid mobile number is required."}])
    if not otp.isdigit() or len(otp) != 6:
        raise ValidationError(
            "Please enter the 6-digit numeric OTP code.",
            details=[{"field": "otp", "code": "INVALID_OTP_FORMAT", "message": "OTP must be a 6-digit number."}],
        )

    otp_row = query_one(
        "SELECT id, phone, purpose, otp_hash, attempts, max_attempts, expires_at, verified_at, consumed_at "
        "FROM otp_verifications "
        "WHERE phone = %s AND purpose = %s AND consumed_at IS NULL "
        "ORDER BY id DESC LIMIT 1",
        (phone, purpose),
    )
    if not otp_row:
        raise ValidationError(
            "No active OTP request found. Please request a new code.",
            details=[{"field": "otp", "code": "OTP_NOT_FOUND", "message": "Please request a new OTP code."}],
        )

    if int(otp_row.get("attempts") or 0) >= int(otp_row.get("max_attempts") or 5):
        raise RateLimitError(
            "Maximum OTP verification attempts exceeded. Please request a new OTP code.",
            retry_after=300,
        )

    expires_at = otp_row.get("expires_at")
    if expires_at is not None and expires_at <= datetime.utcnow():
        raise ValidationError(
            "Expired OTP. Please request a new OTP.",
            details=[{"field": "otp", "code": "EXPIRED_OTP", "message": "Expired OTP. Please request a new OTP."}],
        )

    candidate_hash = hash_reset_token(otp)
    if not secrets.compare_digest(otp_row["otp_hash"], candidate_hash):
        execute_write("UPDATE otp_verifications SET attempts = attempts + 1 WHERE id = %s", (otp_row["id"],))
        raise ValidationError(
            "Invalid OTP. Please enter the correct OTP.",
            details=[{"field": "otp", "code": "INVALID_OTP", "message": "Invalid OTP. Please enter the correct OTP."}],
        )

    if purpose == "register":
        verification_token = generate_reset_token()
        token_hash = hash_reset_token(verification_token)
        execute_write(
            "UPDATE otp_verifications SET verified_at = UTC_TIMESTAMP, verified_token_hash = %s WHERE id = %s",
            (token_hash, otp_row["id"]),
        )
        return success_response(
            data={
                "verified": True,
                "purpose": "register",
                "phone": phone,
                "otp_verification_token": verification_token,
            },
            message="Mobile number verified successfully.",
        )

    if purpose == "verify":
        actor = _extract_request_actor()
        if not actor or normalize_phone(actor.get("phone") or "") != phone:
            raise AuthorizationError("Authenticated user session required to verify this mobile number.")
        execute_write(
            "UPDATE otp_verifications SET verified_at = UTC_TIMESTAMP, consumed_at = UTC_TIMESTAMP WHERE id = %s",
            (otp_row["id"],),
        )
        execute_write(
            "UPDATE users SET phone_verified = 1, phone_verified_at = UTC_TIMESTAMP WHERE id = %s",
            (actor["user_id"],),
        )
        return success_response(
            data={"verified": True, "purpose": "verify", "phone_verified": True},
            message="Mobile number verified for your account.",
        )

    # purpose == "login"
    user_row = query_one(
        "SELECT id, full_name, email, phone, password_hash, role, depot_code, preferred_language, phone_verified, is_active "
        "FROM users WHERE phone = %s LIMIT 1",
        (phone,),
    )
    if not user_row:
        raise APIError(
            "Account not registered. Please create an account.",
            status_code=404,
            code="ACCOUNT_NOT_REGISTERED",
        )
    if not user_row.get("is_active"):
        raise APIError(
            "Account is inactive. Please complete account verification.",
            status_code=403,
            code="ACCOUNT_INACTIVE",
        )

    execute_write(
        "UPDATE otp_verifications SET verified_at = UTC_TIMESTAMP, consumed_at = UTC_TIMESTAMP WHERE id = %s",
        (otp_row["id"],),
    )
    execute_write(
        "UPDATE users SET phone_verified = 1, phone_verified_at = COALESCE(phone_verified_at, UTC_TIMESTAMP), "
        "last_login_at = UTC_TIMESTAMP WHERE id = %s",
        (user_row["id"],),
    )
    user_row = dict(user_row)
    user_row["phone_verified"] = True

    token, ttl_seconds = _create_user_session(user_row, remember_me=remember_me)
    resp_tuple = success_response(
        data={"verified": True, "user": _serialize_user(user_row), "token": token, "remember_me": remember_me},
        message="Signed in via mobile OTP successfully.",
        status_code=200,
    )
    response = make_response(resp_tuple[0], resp_tuple[1])
    _set_auth_cookie(response, token, ttl_seconds)
    return response


@auth_bp.post("/register")
def register_passenger():
    body = request.get_json(silent=True) or {}

    client_ip = _client_ip()
    max_reg = int(current_app.config.get("PUBLIC_RATE_LIMIT_MAX", 30))
    window_sec = int(current_app.config.get("PUBLIC_RATE_LIMIT_WINDOW_SEC", 60))
    reg_key = f"register:{client_ip}"
    limited, retry_after = auth_rate_limiter.is_limited(reg_key, max_reg, window_sec)
    if limited:
        raise RateLimitError("Too many registration attempts. Please try again later.", retry_after=retry_after)
    auth_rate_limiter.record_failure(reg_key, window_sec)

    # Strict privilege boundary: public registration may never create officer/admin accounts
    requested_role = (body.get("role") or "citizen").strip().lower()
    if requested_role != "citizen":
        raise AuthorizationError("Privileged roles can only be created by an authorized administrator.")

    full_name = (body.get("full_name") or "").strip()
    raw_phone = (body.get("phone") or "").strip()
    phone = normalize_phone(raw_phone)
    email = (body.get("email") or "").strip().lower() or None
    password = body.get("password") or ""
    confirm_password = body.get("confirm_password") or ""
    preferred_language = (body.get("preferred_language") or "en").strip().lower()
    privacy_consent = bool(body.get("privacy_consent"))

    errors = []
    if len(full_name) < 2:
        errors.append({"field": "full_name", "code": "NAME_TOO_SHORT", "message": "Full name must be at least 2 characters."})
    if not raw_phone or not is_valid_phone(phone):
        errors.append({"field": "phone", "code": "INVALID_PHONE", "message": "A valid 10-digit mobile number is required."})
    if email is not None and not is_valid_email(email):
        errors.append({"field": "email", "code": "INVALID_EMAIL", "message": "Please provide a valid email address."})

    errors.extend(validate_password_strength(password))

    if password != confirm_password:
        errors.append({"field": "confirm_password", "code": "PASSWORD_MISMATCH", "message": "Passwords do not match."})
    if preferred_language not in VALID_LANGUAGES:
        errors.append({"field": "preferred_language", "code": "INVALID_LANGUAGE", "message": "Preferred language must be 'en' or 'ta'."})
    if not privacy_consent:
        errors.append({"field": "privacy_consent", "code": "CONSENT_REQUIRED", "message": "You must accept the Privacy Policy to register."})

    otp_verification_token = (body.get("otp_verification_token") or "").strip()
    require_otp = bool(current_app.config.get("REQUIRE_OTP_FOR_REGISTRATION", True))
    otp_row_id = None

    if require_otp:
        if not otp_verification_token:
            errors.append(
                {
                    "field": "otp",
                    "code": "OTP_REQUIRED",
                    "message": "Mobile number OTP verification is mandatory before creating an account.",
                }
            )
        elif phone:
            token_hash = hash_reset_token(otp_verification_token)
            otp_row = query_one(
                "SELECT id, expires_at, verified_at, consumed_at "
                "FROM otp_verifications "
                "WHERE phone = %s AND purpose = 'register' AND verified_token_hash = %s LIMIT 1",
                (phone, token_hash),
            )
            if (
                not otp_row
                or otp_row.get("verified_at") is None
                or otp_row.get("consumed_at") is not None
                or (otp_row.get("expires_at") is not None and otp_row["expires_at"] <= datetime.utcnow())
            ):
                errors.append(
                    {
                        "field": "otp",
                        "code": "INVALID_OTP_TOKEN",
                        "message": "Mobile OTP verification is invalid or expired. Please verify your mobile number again.",
                    }
                )
            else:
                otp_row_id = otp_row["id"]

    if errors:
        raise ValidationError("Registration validation failed.", details=errors)

    existing_phone = query_one("SELECT id FROM users WHERE phone = %s LIMIT 1", (phone,))
    if existing_phone:
        raise ConflictError(
            "This mobile number is already registered.",
            details={"field": "phone", "code": "DUPLICATE_PHONE"},
        )

    if email:
        existing_email = query_one("SELECT id FROM users WHERE email = %s LIMIT 1", (email,))
        if existing_email:
            raise ConflictError(
                "An account with this email address already exists.",
                details={"field": "email", "code": "DUPLICATE_EMAIL"},
            )

    pw_hash = hash_password(password)
    is_phone_verified = 1 if (otp_row_id is not None or not require_otp) else 0
    user_id = execute_write(
        "INSERT INTO users (full_name, email, phone, password_hash, role, preferred_language, phone_verified, phone_verified_at, privacy_consent, privacy_consent_at, is_active) "
        "VALUES (%s, %s, %s, %s, 'citizen', %s, %s, UTC_TIMESTAMP, 1, UTC_TIMESTAMP, 1)",
        (full_name, email, phone, pw_hash, preferred_language, is_phone_verified),
    )

    if otp_row_id is not None:
        execute_write("UPDATE otp_verifications SET consumed_at = UTC_TIMESTAMP WHERE id = %s", (otp_row_id,))

    user_row = {
        "id": user_id,
        "full_name": full_name,
        "email": email,
        "phone": phone,
        "role": "citizen",
        "preferred_language": preferred_language,
        "depot_code": None,
        "phone_verified": bool(is_phone_verified),
    }
    token, ttl_seconds = _create_user_session(user_row, remember_me=False)
    resp_tuple = success_response(
        data={"user": _serialize_user(user_row), "token": token},
        message="Passenger account registered successfully.",
        status_code=201,
    )
    response = make_response(resp_tuple[0], resp_tuple[1])
    _set_auth_cookie(response, token, ttl_seconds)
    return response


@auth_bp.post("/login")
def login():
    body = request.get_json(silent=True) or {}
    identifier = (body.get("identifier") or body.get("email") or body.get("phone") or "").strip()
    password = body.get("password") or ""
    remember_me = bool(body.get("remember_me"))

    if not identifier or not password:
        raise ValidationError(
            "Mobile number/email and password are required.",
            details=[{"field": "identifier", "code": "CREDENTIALS_REQUIRED", "message": "Mobile number or email and password are required."}],
        )

    client_ip = _client_ip()
    max_attempts = int(current_app.config.get("LOGIN_RATE_LIMIT_MAX", 5))
    window_sec = int(current_app.config.get("LOGIN_RATE_LIMIT_WINDOW_SEC", 900))

    norm_id = identifier.lower() if "@" in identifier else normalize_phone(identifier)
    rate_key = f"login:{client_ip}:{norm_id}"
    limited, retry_after = auth_rate_limiter.is_limited(rate_key, max_attempts, window_sec)
    if limited:
        raise RateLimitError(
            "Too many failed login attempts. Please try again later.",
            retry_after=retry_after,
        )

    if "@" in identifier:
        user_row = query_one(
            "SELECT id, full_name, email, phone, password_hash, role, depot_code, preferred_language, phone_verified, is_active "
            "FROM users WHERE email = %s LIMIT 1",
            (norm_id,),
        )
    else:
        user_row = query_one(
            "SELECT id, full_name, email, phone, password_hash, role, depot_code, preferred_language, phone_verified, is_active "
            "FROM users WHERE phone = %s LIMIT 1",
            (norm_id,),
        )

    valid_user = False
    if user_row and not user_row.get("is_active"):
        verify_password(DUMMY_PASSWORD_HASH, password)
        raise APIError(
            "Account is inactive. Please complete account verification.",
            status_code=403,
            code="ACCOUNT_INACTIVE",
        )
    if user_row and user_row.get("is_active"):
        valid_user = verify_password(user_row["password_hash"], password)
    else:
        # Constant-time defense against account enumeration
        verify_password(DUMMY_PASSWORD_HASH, password)

    try:
        execute_write(
            "INSERT INTO login_attempts (identifier, ip_address, succeeded, attempted_at) "
            "VALUES (%s, %s, %s, UTC_TIMESTAMP)",
            (norm_id[:180], client_ip[:45], 1 if valid_user else 0),
        )
    except DatabaseError:
        pass

    if not valid_user:
        auth_rate_limiter.record_failure(rate_key, window_sec)
        raise AuthenticationError(
            "Invalid mobile number/email or password.",
            code="INVALID_CREDENTIALS",
        )

    auth_rate_limiter.clear(rate_key)
    if needs_password_rehash(user_row["password_hash"]):
        try:
            execute_write(
                "UPDATE users SET password_hash = %s WHERE id = %s",
                (hash_password(password), user_row["id"]),
            )
        except DatabaseError:
            pass
    execute_write("UPDATE users SET last_login_at = UTC_TIMESTAMP WHERE id = %s", (user_row["id"],))

    token, ttl_seconds = _create_user_session(user_row, remember_me=remember_me)
    resp_tuple = success_response(
        data={"user": _serialize_user(user_row), "token": token, "remember_me": remember_me},
        message="Signed in successfully.",
        status_code=200,
    )
    response = make_response(resp_tuple[0], resp_tuple[1])
    _set_auth_cookie(response, token, ttl_seconds)
    return response


@auth_bp.post("/logout")
def logout():
    actor = _extract_request_actor()
    if actor and actor.get("token_jti"):
        execute_write(
            "UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP WHERE token_jti = %s",
            (actor["token_jti"],),
        )
    resp_tuple = success_response(data={"logged_out": True}, message="Signed out successfully.")
    response = make_response(resp_tuple[0], resp_tuple[1])
    _clear_auth_cookie(response)
    return response


@auth_bp.get("/me")
@require_auth
def get_current_actor():
    return success_response(data={"user": g.current_actor, "actor": g.current_actor}, message="Authenticated user context.")


@auth_bp.post("/forgot-password")
def forgot_password():
    body = request.get_json(silent=True) or {}
    identifier = (body.get("identifier") or body.get("email") or body.get("phone") or "").strip()
    if not identifier:
        raise ValidationError(
            "Please enter your registered mobile number or email address.",
            details=[{"field": "identifier", "code": "IDENTIFIER_REQUIRED", "message": "Mobile number or email is required."}],
        )

    client_ip = _client_ip()
    max_attempts = int(current_app.config.get("LOGIN_RATE_LIMIT_MAX", 5))
    window_sec = int(current_app.config.get("LOGIN_RATE_LIMIT_WINDOW_SEC", 900))
    rate_key = f"forgot:{client_ip}"
    limited, retry_after = auth_rate_limiter.is_limited(rate_key, max_attempts, window_sec)
    if limited:
        raise RateLimitError("Too many password reset requests. Please try again later.", retry_after=retry_after)
    auth_rate_limiter.record_failure(rate_key, window_sec)

    norm_id = identifier.lower() if "@" in identifier else normalize_phone(identifier)
    if "@" in identifier:
        user_row = query_one("SELECT id, email, phone, is_active FROM users WHERE email = %s LIMIT 1", (norm_id,))
    else:
        user_row = query_one("SELECT id, email, phone, is_active FROM users WHERE phone = %s LIMIT 1", (norm_id,))

    data_payload = {"accepted": True}
    if user_row and user_row.get("is_active"):
        raw_token = generate_reset_token()
        token_hash = hash_reset_token(raw_token)
        ttl_min = int(current_app.config.get("PASSWORD_RESET_TTL_MINUTES", 30))
        expires_at = (datetime.utcnow() + timedelta(minutes=ttl_min)).strftime("%Y-%m-%d %H:%M:%S")
        execute_write(
            "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (%s, %s, %s)",
            (user_row["id"], token_hash, expires_at),
        )
        reset_msg = (
            f"Women's Bus Rights Portal password reset token: {raw_token}. "
            f"This token expires in {ttl_min} minutes."
        )
        if user_row.get("email"):
            send_email_notification(
                user_row["email"],
                "Women's Bus Rights Portal - Password Reset Instructions",
                reset_msg,
            )
        elif user_row.get("phone"):
            send_sms_notification(user_row["phone"], reset_msg)
        if current_app.config.get("ALLOW_DEV_RESET_PREVIEW"):
            data_payload["dev_reset_token"] = raw_token

    return success_response(
        data=data_payload,
        message="If an account matches that mobile number or email, password reset instructions have been issued.",
    )


@auth_bp.post("/reset-password")
def reset_password():
    body = request.get_json(silent=True) or {}
    raw_token = (body.get("token") or "").strip()
    password = body.get("password") or ""
    confirm_password = body.get("confirm_password") or ""

    errors = []
    if not raw_token:
        errors.append({"field": "token", "code": "RESET_TOKEN_REQUIRED", "message": "Reset token is required."})
    errors.extend(validate_password_strength(password))
    if password != confirm_password:
        errors.append({"field": "confirm_password", "code": "PASSWORD_MISMATCH", "message": "Passwords do not match."})
    if errors:
        raise ValidationError("Password reset validation failed.", details=errors)

    token_hash = hash_reset_token(raw_token)
    reset_row = query_one(
        "SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = %s LIMIT 1",
        (token_hash,),
    )

    if not reset_row or reset_row.get("used_at") is not None:
        raise ValidationError(
            "Invalid or already used password reset token.",
            details=[{"field": "token", "code": "INVALID_RESET_TOKEN", "message": "Reset token is invalid or already used."}],
        )

    if reset_row.get("expires_at") is not None and reset_row["expires_at"] <= datetime.utcnow():
        raise ValidationError(
            "Password reset token has expired.",
            details=[{"field": "token", "code": "EXPIRED_RESET_TOKEN", "message": "Reset token has expired."}],
        )

    new_hash = hash_password(password)
    user_id = int(reset_row["user_id"])
    execute_write("UPDATE users SET password_hash = %s WHERE id = %s", (new_hash, user_id))
    execute_write("UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP WHERE id = %s", (reset_row["id"],))
    execute_write(
        "UPDATE user_sessions SET revoked_at = UTC_TIMESTAMP WHERE user_id = %s AND revoked_at IS NULL",
        (user_id,),
    )

    resp_tuple = success_response(
        data={"reset": True},
        message="Password updated successfully. Please sign in with your new password.",
    )
    response = make_response(resp_tuple[0], resp_tuple[1])
    _clear_auth_cookie(response)
    return response


def _fetch_supabase_user(access_token: str) -> dict:
    """Verify a Supabase Auth access token directly against Supabase Auth /auth/v1/user."""
    supabase_url = (current_app.config.get("SUPABASE_URL") or "").strip().rstrip("/")
    publishable_key = (current_app.config.get("SUPABASE_PUBLISHABLE_KEY") or "").strip()
    if not supabase_url or not publishable_key:
        raise APIError(
            "Supabase authentication bridge is not configured on the backend.",
            status_code=503,
            code="SUPABASE_NOT_CONFIGURED",
        )

    req = UrlRequest(
        f"{supabase_url}/auth/v1/user",
        headers={
            "Authorization": f"Bearer {access_token}",
            "apikey": publishable_key,
            "Accept": "application/json",
        },
        method="GET",
    )
    try:
        with urlopen(req, timeout=8) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except UrlHTTPError as exc:
        if exc.code in {401, 403}:
            raise AuthenticationError("Supabase session is invalid or expired.", code="INVALID_SUPABASE_TOKEN") from exc
        raise APIError(
            "Unable to verify Supabase session right now.",
            status_code=503,
            code="SUPABASE_UNAVAILABLE",
        ) from exc
    except (URLError, TimeoutError, ValueError) as exc:
        raise APIError(
            "Unable to reach Supabase authentication service.",
            status_code=503,
            code="SUPABASE_UNAVAILABLE",
        ) from exc


@auth_bp.post("/supabase-exchange")
def supabase_session_exchange():
    """Exchange a verified Supabase email session for a synced MySQL-backed portal session."""
    body = request.get_json(silent=True) or {}
    access_token = (body.get("access_token") or "").strip()
    remember_me = bool(body.get("remember_me"))
    if not access_token:
        raise ValidationError(
            "Supabase access token is required.",
            details=[{"field": "access_token", "code": "TOKEN_REQUIRED", "message": "Access token is required."}],
        )

    sb_user = _fetch_supabase_user(access_token)
    email = (sb_user.get("email") or "").strip().lower()
    if not email or not is_valid_email(email):
        raise AuthenticationError("Supabase account does not contain a valid verified email address.")

    if not (sb_user.get("email_confirmed_at") or sb_user.get("confirmed_at")):
        raise APIError(
            "Please verify your email address using the OTP sent to your inbox before signing in.",
            status_code=403,
            code="EMAIL_NOT_CONFIRMED",
        )

    meta = sb_user.get("user_metadata") or {}
    user_row = query_one(
        "SELECT id, full_name, email, phone, password_hash, role, depot_code, preferred_language, phone_verified, is_active "
        "FROM users WHERE email = %s LIMIT 1",
        (email,),
    )
    if user_row and not user_row.get("is_active"):
        raise APIError(
            "Account is inactive. Please complete account verification.",
            status_code=403,
            code="ACCOUNT_INACTIVE",
        )

    if not user_row:
        raw_name = str(meta.get("full_name") or email.split("@")[0]).strip()
        full_name = raw_name[:120] if len(raw_name) >= 2 else f"{raw_name} User"
        preferred_language = str(meta.get("preferred_language") or "en").strip().lower()
        if preferred_language not in VALID_LANGUAGES:
            preferred_language = "en"

        candidate_phone = normalize_phone(str(meta.get("phone") or ""))
        phone = None
        if candidate_phone and is_valid_phone(candidate_phone):
            taken = query_one("SELECT id FROM users WHERE phone = %s LIMIT 1", (candidate_phone,))
            if not taken:
                phone = candidate_phone

        pw_hash = hash_password(secrets.token_urlsafe(32))
        user_id = execute_write(
            "INSERT INTO users (full_name, email, phone, password_hash, role, preferred_language, phone_verified, phone_verified_at, privacy_consent, privacy_consent_at, is_active) "
            "VALUES (%s, %s, %s, %s, 'citizen', %s, %s, UTC_TIMESTAMP, 1, UTC_TIMESTAMP, 1)",
            (full_name, email, phone, pw_hash, preferred_language, 0),
        )
        user_row = {
            "id": user_id,
            "full_name": full_name,
            "email": email,
            "phone": phone,
            "role": "citizen",
            "depot_code": None,
            "preferred_language": preferred_language,
            "phone_verified": False,
            "is_active": True,
        }
    else:
        execute_write("UPDATE users SET last_login_at = UTC_TIMESTAMP WHERE id = %s", (user_row["id"],))

    token, ttl_seconds = _create_user_session(user_row, remember_me=remember_me)
    resp_tuple = success_response(
        data={"user": _serialize_user(user_row), "token": token, "auth_provider": "supabase"},
        message="Signed in via Supabase Authentication.",
        status_code=200,
    )
    response = make_response(resp_tuple[0], resp_tuple[1])
    _set_auth_cookie(response, token, ttl_seconds)
    return response
