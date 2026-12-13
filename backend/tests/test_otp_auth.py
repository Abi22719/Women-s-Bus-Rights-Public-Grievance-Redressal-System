"""Backend tests for mandatory Mobile Number + OTP registration, OTP login, and verification."""

from app import create_app
from tests.test_app import client, store  # noqa: F401


def test_mandatory_mobile_otp_registration_and_replay_protection(client, store, monkeypatch):  # noqa: F811
    client.application.config["REQUIRE_OTP_FOR_REGISTRATION"] = True

    # 1. Production enforces mandatory OTP & disables dev OTP preview
    monkeypatch.setenv("SECRET_KEY", "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4")
    monkeypatch.setenv("JWT_SECRET_KEY", "z9y8x7w6v5u4z9y8x7w6v5u4z9y8x7w6")
    prod_app = create_app("production")
    assert prod_app.config["REQUIRE_OTP_FOR_REGISTRATION"] is True
    assert prod_app.config["ALLOW_DEV_OTP_PREVIEW"] is False

    # 2. Attempting registration without OTP verification token is rejected (422)
    unverified_res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Kavya Citizen",
            "phone": "9876540123",
            "password": "StrongPass@123",
            "confirm_password": "StrongPass@123",
            "preferred_language": "ta",
            "privacy_consent": True,
        },
    )
    assert unverified_res.status_code == 422
    assert any(d.get("code") == "OTP_REQUIRED" for d in unverified_res.get_json()["error"]["details"])

    # 3. Request registration OTP
    otp_req = client.post("/api/v1/auth/otp/request", json={"phone": "9876540123", "purpose": "register"})
    assert otp_req.status_code == 200
    otp_data = otp_req.get_json()["data"]
    assert otp_data["phone_masked"] == "******0123"
    dev_otp = otp_data["dev_otp_preview"]
    assert len(dev_otp) == 6 and dev_otp.isdigit()
    assert any(a["action_type"] == "OTP_REQUESTED" for a in store.audit_logs)

    # 4. Wrong OTP fails cleanly without crashing
    bad_verify = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "9876540123", "otp": "000000" if dev_otp != "000000" else "999999", "purpose": "register"},
    )
    assert bad_verify.status_code == 422

    # 5. Valid OTP returns otp_verification_token
    ok_verify = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "9876540123", "otp": dev_otp, "purpose": "register"},
    )
    assert ok_verify.status_code == 200
    ver_token = ok_verify.get_json()["data"]["otp_verification_token"]
    assert ver_token

    # 6. Register succeeds with valid otp_verification_token and marks phone_verified=True
    reg_res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Kavya Citizen",
            "phone": "9876540123",
            "otp_verification_token": ver_token,
            "password": "StrongPass@123",
            "confirm_password": "StrongPass@123",
            "preferred_language": "ta",
            "privacy_consent": True,
        },
    )
    assert reg_res.status_code == 201
    user_payload = reg_res.get_json()["data"]["user"]
    assert user_payload["phone_verified"] is True
    assert reg_res.get_json()["data"]["token"]

    # 7. Replay of already-consumed otp_verification_token with another phone is blocked
    replay_res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Another User",
            "phone": "9876540124",
            "otp_verification_token": ver_token,
            "password": "StrongPass@123",
            "confirm_password": "StrongPass@123",
            "privacy_consent": True,
        },
    )
    assert replay_res.status_code == 422


def test_mobile_otp_login_lockout_and_account_verify(client, store):  # noqa: F811
    client.application.config["REQUIRE_OTP_FOR_REGISTRATION"] = True
    req_otp = client.post("/api/v1/auth/otp/request", json={"phone": "9876540999", "purpose": "register"})
    ver_tok = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "9876540999", "otp": req_otp.get_json()["data"]["dev_otp_preview"], "purpose": "register"},
    ).get_json()["data"]["otp_verification_token"]

    client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Divya Citizen",
            "phone": "9876540999",
            "otp_verification_token": ver_tok,
            "password": "StrongPass@123",
            "confirm_password": "StrongPass@123",
            "privacy_consent": True,
        },
    )

    # Request login OTP & test lockout after 5 wrong attempts
    login_req = client.post("/api/v1/auth/otp/request", json={"phone": "9876540999", "purpose": "login"})
    assert login_req.status_code == 200
    real_login_otp = login_req.get_json()["data"]["dev_otp_preview"]
    wrong_code = "111111" if real_login_otp != "111111" else "222222"

    for _ in range(5):
        bad = client.post("/api/v1/auth/otp/verify", json={"phone": "9876540999", "otp": wrong_code, "purpose": "login"})
        assert bad.status_code == 422

    locked = client.post("/api/v1/auth/otp/verify", json={"phone": "9876540999", "otp": real_login_otp, "purpose": "login"})
    assert locked.status_code == 429

    # Fresh login OTP signs in cleanly
    login_req2 = client.post("/api/v1/auth/otp/request", json={"phone": "9876540999", "purpose": "login"})
    ok_login = client.post(
        "/api/v1/auth/otp/verify",
        json={
            "phone": "9876540999",
            "otp": login_req2.get_json()["data"]["dev_otp_preview"],
            "purpose": "login",
            "remember_me": True,
        },
    )
    assert ok_login.status_code == 200
    assert ok_login.get_json()["data"]["user"]["phone"] == "9876540999"
    assert ok_login.get_json()["data"]["token"]


def test_argon2id_hashing_legacy_scrypt_rehash_and_otp_cooldown(client, store):  # noqa: F811
    from werkzeug.security import generate_password_hash
    from app.auth.security import auth_rate_limiter, hash_password, needs_password_rehash, verify_password

    new_hash = hash_password("Citizen@1234")
    assert new_hash.startswith("$argon2id$")
    assert verify_password(new_hash, "Citizen@1234") is True
    assert needs_password_rehash(new_hash) is False

    # Status reports argon2id
    status_res = client.get("/api/v1/auth/status")
    assert status_res.status_code == 200
    assert status_res.get_json()["data"]["password_hashing"] == "argon2id"

    # Legacy scrypt user verifies and transparently upgrades to Argon2id on login
    legacy_hash = generate_password_hash("LegacyPass@123", method="scrypt")
    assert needs_password_rehash(legacy_hash) is True
    store.users.append(
        {
            "id": 99,
            "full_name": "Legacy Passenger",
            "email": "legacy_argon@example.org",
            "phone": "9876500999",
            "password_hash": legacy_hash,
            "role": "citizen",
            "depot_code": None,
            "preferred_language": "en",
            "privacy_consent": 1,
            "is_active": 1,
        }
    )
    login_res = client.post(
        "/api/v1/auth/login",
        json={"identifier": "legacy_argon@example.org", "password": "LegacyPass@123"},
    )
    assert login_res.status_code == 200
    upgraded_user = next(u for u in store.users if u["id"] == 99)
    assert upgraded_user["password_hash"].startswith("$argon2id$")

    # Backend OTP resend cooldown returns 429 when requested within cooldown window
    auth_rate_limiter.reset_all()
    client.application.config["OTP_RESEND_COOLDOWN_SEC"] = 30
    first_otp = client.post("/api/v1/auth/otp/request", json={"phone": "9876548888", "purpose": "register"})
    assert first_otp.status_code == 200
    second_otp = client.post("/api/v1/auth/otp/request", json={"phone": "9876548888", "purpose": "register"})
    assert second_otp.status_code == 429
    assert int(second_otp.headers.get("Retry-After", "0")) >= 1

    # When dev preview is disabled and SMS provider fails/unconfigured, endpoint fails closed (503)
    client.application.config["ALLOW_DEV_OTP_PREVIEW"] = False
    client.application.config["OTP_RESEND_COOLDOWN_SEC"] = 0
    no_sms_res = client.post("/api/v1/auth/otp/request", json={"phone": "9876548889", "purpose": "register"})
    assert no_sms_res.status_code == 503
    assert no_sms_res.get_json()["error"]["code"] == "OTP_DELIVERY_UNAVAILABLE"


def test_module5_otp_auth_all_error_and_lifecycle_scenarios(client, store):  # noqa: F811
    from datetime import datetime, timedelta

    client.application.config["REQUIRE_OTP_FOR_REGISTRATION"] = True
    client.application.config["ALLOW_DEV_OTP_PREVIEW"] = True
    client.application.config["OTP_RESEND_COOLDOWN_SEC"] = 0

    # 3. Unregistered mobile number
    unreg_res = client.post("/api/v1/auth/otp/request", json={"phone": "+91 98111 22333", "purpose": "login"})
    assert unreg_res.status_code == 404
    assert unreg_res.get_json()["error"]["code"] == "ACCOUNT_NOT_REGISTERED"
    assert "Please create an account" in unreg_res.get_json()["error"]["message"]

    # 1. New user registration with Indian mobile formatting
    reg_otp_req = client.post("/api/v1/auth/otp/request", json={"phone": "+91 98111-22333", "purpose": "register"})
    assert reg_otp_req.status_code == 200
    reg_otp = reg_otp_req.get_json()["data"]["dev_otp_preview"]

    # 5. Incorrect OTP
    bad_otp = "000000" if reg_otp != "000000" else "999999"
    bad_verify = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "9811122333", "otp": bad_otp, "purpose": "register"},
    )
    assert bad_verify.status_code == 422
    assert bad_verify.get_json()["error"]["details"][0]["code"] == "INVALID_OTP"

    # Correct OTP -> verify -> register
    ver_tok = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "9811122333", "otp": reg_otp, "purpose": "register"},
    ).get_json()["data"]["otp_verification_token"]

    reg_ok = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Nandhini Devi",
            "phone": "09811122333",
            "email": "nandhini@example.org",
            "otp_verification_token": ver_tok,
            "password": "StrongPass@123",
            "confirm_password": "StrongPass@123",
            "preferred_language": "ta",
            "privacy_consent": True,
        },
    )
    assert reg_ok.status_code == 201
    assert reg_ok.get_json()["data"]["user"]["is_active"] is True
    assert reg_ok.get_json()["data"]["user"]["phone"] == "9811122333"

    # 4. Duplicate mobile registration
    dup_req = client.post("/api/v1/auth/otp/request", json={"phone": "9811122333", "purpose": "register"})
    assert dup_req.status_code == 409
    assert dup_req.get_json()["error"]["details"]["code"] == "DUPLICATE_PHONE"

    # 2 & 8. Existing user mobile OTP login and logout
    login_otp_req = client.post("/api/v1/auth/otp/request", json={"phone": "+919811122333", "purpose": "login"})
    assert login_otp_req.status_code == 200
    login_otp = login_otp_req.get_json()["data"]["dev_otp_preview"]
    login_ok = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "9811122333", "otp": login_otp, "purpose": "login"},
    )
    assert login_ok.status_code == 200
    tok = login_ok.get_json()["data"]["token"]
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 200
    assert client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {tok}"}).status_code == 200
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 401

    # 6. Expired OTP
    exp_req = client.post("/api/v1/auth/otp/request", json={"phone": "9811122333", "purpose": "login"})
    exp_otp = exp_req.get_json()["data"]["dev_otp_preview"]
    store.otp_verifications[-1]["expires_at"] = datetime.utcnow() - timedelta(minutes=1)
    exp_res = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": "9811122333", "otp": exp_otp, "purpose": "login"},
    )
    assert exp_res.status_code == 422
    assert exp_res.get_json()["error"]["details"][0]["code"] == "EXPIRED_OTP"

    # 7. Inactive account blocked cleanly for both OTP and password login
    created_user = next(u for u in store.users if u["phone"] == "9811122333")
    created_user["is_active"] = 0
    inact_otp = client.post("/api/v1/auth/otp/request", json={"phone": "9811122333", "purpose": "login"})
    assert inact_otp.status_code == 403
    assert inact_otp.get_json()["error"]["code"] == "ACCOUNT_INACTIVE"
    inact_pw = client.post(
        "/api/v1/auth/login",
        json={"identifier": "9811122333", "password": "StrongPass@123"},
    )
    assert inact_pw.status_code == 403
    assert inact_pw.get_json()["error"]["code"] == "ACCOUNT_INACTIVE"


def test_supabase_session_exchange_syncs_mysql_user_and_requires_confirmation(client, store, monkeypatch):  # noqa: F811
    # 1. Unconfirmed email must be blocked cleanly (403 EMAIL_NOT_CONFIRMED)
    monkeypatch.setattr(
        "app.auth.routes._fetch_supabase_user",
        lambda _tok: {
            "id": "sb-uuid-1",
            "email": "unconfirmed_sb@example.com",
            "email_confirmed_at": None,
            "user_metadata": {"full_name": "Unconfirmed User"},
        },
    )
    unconfirmed = client.post("/api/v1/auth/supabase-exchange", json={"access_token": "sb-tok-1"})
    assert unconfirmed.status_code == 403
    assert unconfirmed.get_json()["error"]["code"] == "EMAIL_NOT_CONFIRMED"

    # 2. Confirmed email creates citizen account in MySQL/store & issues working portal session
    monkeypatch.setattr(
        "app.auth.routes._fetch_supabase_user",
        lambda _tok: {
            "id": "sb-uuid-2",
            "email": "arokkiya.sb@example.com",
            "email_confirmed_at": "2026-12-07T14:00:00Z",
            "user_metadata": {"full_name": "Arokkiya Supabase", "preferred_language": "ta", "phone": "+91 98401 23456"},
        },
    )
    ex = client.post("/api/v1/auth/supabase-exchange", json={"access_token": "sb-tok-2", "remember_me": True})
    assert ex.status_code == 200
    data = ex.get_json()["data"]
    assert data["auth_provider"] == "supabase"
    assert data["user"]["email"] == "arokkiya.sb@example.com"
    assert data["user"]["role"] == "citizen"
    assert data["user"]["phone"] == "9840123456"
    assert data["token"]

    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {data['token']}"})
    assert me.status_code == 200
    assert me.get_json()["data"]["user"]["email"] == "arokkiya.sb@example.com"
