"""Module 18 security, privacy compliance, health/readiness, and production configuration tests."""

import io
import pytest
from app import create_app
from tests.test_app import client, store  # noqa: F401


def _register_user(test_client, full_name="Test Citizen", phone="9876543210", email=None):
    res = test_client.post(
        "/api/v1/auth/register",
        json={
            "full_name": full_name,
            "phone": phone,
            "email": email,
            "password": "UserPass@123",
            "confirm_password": "UserPass@123",
            "preferred_language": "en",
            "privacy_consent": True,
        },
    )
    assert res.status_code == 201, res.get_json()
    return res.get_json()["data"]


def test_security_headers_and_fail_closed_production_secrets(client, monkeypatch):  # noqa: F811
    res = client.get("/api/v1/auth/status")
    assert res.status_code == 200
    assert res.headers.get("X-Content-Type-Options") == "nosniff"
    assert res.headers.get("X-Frame-Options") == "DENY"
    assert res.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"
    assert "default-src 'none'" in (res.headers.get("Content-Security-Policy") or "")
    assert res.headers.get("Cache-Control") == "no-store"

    # Production startup must reject default dev/placeholder secrets
    monkeypatch.setenv("SECRET_KEY", "dev-secret-key-change-in-production")
    monkeypatch.setenv("JWT_SECRET_KEY", "dev-jwt-secret-change-in-production")
    with pytest.raises(RuntimeError, match="Production configuration rejected"):
        create_app("production")

    # Strong production secrets succeed and enable HSTS + strict CSRF + Secure cookies
    monkeypatch.setenv("SECRET_KEY", "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4")
    monkeypatch.setenv("JWT_SECRET_KEY", "z9y8x7w6v5u4z9y8x7w6v5u4z9y8x7w6")
    prod_app = create_app("production")
    assert prod_app.config["SESSION_COOKIE_SECURE"] is True
    assert prod_app.config["SESSION_COOKIE_SAMESITE"] == "Strict"
    assert prod_app.config["CSRF_ENABLED"] is True
    assert prod_app.config["ALLOW_DEV_RESET_PREVIEW"] is False
    prod_res = prod_app.test_client().get("/")
    assert "max-age=31536000" in (prod_res.headers.get("Strict-Transport-Security") or "")


def test_csrf_protection_enforced_for_cookie_mutations(store, tmp_path):  # noqa: F811
    app = create_app("testing")
    app.config["CSRF_ENABLED"] = True
    app.config["UPLOAD_FOLDER"] = tmp_path / "csrf_evidence"
    c = app.test_client()

    reg = _register_user(c, full_name="Divya Cookie", phone="9876500111")
    assert reg["token"]
    # Registration sets both HttpOnly session cookie and wbr_csrf cookie
    csrf_cookie = c.get_cookie("wbr_csrf")
    assert csrf_cookie is not None

    # Mutation via cookie WITHOUT X-CSRF-Token must be blocked (403)
    blocked = c.patch(
        "/api/v1/passenger/profile",
        json={"full_name": "Divya Updated", "preferred_language": "ta"},
    )
    assert blocked.status_code == 403
    assert blocked.get_json()["error"]["code"] == "FORBIDDEN"

    # Mutation via cookie WITH matching X-CSRF-Token succeeds (200)
    allowed = c.patch(
        "/api/v1/passenger/profile",
        headers={"X-CSRF-Token": csrf_cookie.value},
        json={"full_name": "Divya Updated", "preferred_language": "ta"},
    )
    assert allowed.status_code == 200
    assert allowed.get_json()["data"]["profile"]["preferred_language"] == "ta"


def test_sql_injection_inputs_and_rate_limiting(client):  # noqa: F811
    # Attempting SQL injection payload in login & complaint tracking never leaks SQL or bypasses auth
    sqli_login = client.post(
        "/api/v1/auth/login",
        json={"identifier": "' OR '1'='1' --", "password": "' OR '1'='1"},
    )
    assert sqli_login.status_code == 401

    sqli_track = client.get("/api/v1/complaints/track/' OR 1=1;--")
    assert sqli_track.status_code == 404

    # Public complaint submission rate limit triggers HTTP 429 + Retry-After when cap exceeded
    client.application.config["PUBLIC_RATE_LIMIT_MAX"] = 2
    payload = {
        "route_number": "21G",
        "boarding_stop": "Guindy",
        "category": "bus_passed_without_stopping",
        "description": "Bus skipped waiting women passengers at stop.",
        "incident_date": "2026-12-01",
        "incident_time_only": "09:15",
    }
    assert client.post("/api/v1/complaints", json=payload).status_code == 201
    assert client.post("/api/v1/complaints", json=payload).status_code == 201
    limited = client.post("/api/v1/complaints", json=payload)
    assert limited.status_code == 429
    assert int(limited.headers.get("Retry-After", "0")) >= 1


def test_evidence_malware_executable_and_double_extension_blocked(client):  # noqa: F811
    reg = _register_user(client, full_name="Meena Safety", phone="9876500222")
    headers = {"Authorization": f"Bearer {reg['token']}"}

    comp = client.post(
        "/api/v1/complaints",
        headers=headers,
        json={
            "route_number": "47A",
            "boarding_stop": "T Nagar",
            "category": "refused_travel",
            "description": "Conductor denied zero ticket travel.",
            "incident_date": "2026-12-01",
            "incident_time_only": "18:20",
        },
    )
    code = comp.get_json()["data"]["tracking_code"]

    # Double executable extension blocked
    res_double = client.post(
        f"/api/v1/evidence/complaint/{code}",
        headers=headers,
        data={"evidence": (io.BytesIO(b"\xff\xd8\xff\xe0jpgdata"), "shell.php.jpg")},
        content_type="multipart/form-data",
    )
    assert res_double.status_code == 422

    # EICAR signature inside PNG blocked
    res_eicar = client.post(
        f"/api/v1/evidence/complaint/{code}",
        headers=headers,
        data={"evidence": (io.BytesIO(b"\x89PNG\r\n\x1a\nX5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"), "bad.png")},
        content_type="multipart/form-data",
    )
    assert res_eicar.status_code == 422

    # Other unauthorized citizen cannot read complaint evidence
    other = _register_user(client, full_name="Other Citizen", phone="9876500333")
    res_other = client.get(
        f"/api/v1/evidence/complaint/{code}",
        headers={"Authorization": f"Bearer {other['token']}"},
    )
    assert res_other.status_code == 403


def test_privacy_export_deletion_request_and_health_readiness(client, store, monkeypatch):  # noqa: F811
    reg = _register_user(client, full_name="Lakshmi Privacy", phone="9876500444", email="lakshmi@example.org")
    headers = {"Authorization": f"Bearer {reg['token']}"}

    # Export data omits password_hash and logs audit trail
    exp_res = client.get("/api/v1/passenger/privacy/export", headers=headers)
    assert exp_res.status_code == 200
    exp = exp_res.get_json()["data"]["export"]
    assert exp["profile"]["full_name"] == "Lakshmi Privacy"
    assert "password_hash" not in exp["profile"]
    assert any(a["action_type"] == "USER_DATA_EXPORTED" for a in store.audit_logs)

    # Submit deletion request & prevent duplicate pending request
    del_res = client.post(
        "/api/v1/passenger/privacy/deletion-request",
        headers=headers,
        json={"request_type": "anonymization", "reason": "No longer using portal"},
    )
    assert del_res.status_code == 201
    assert del_res.get_json()["data"]["request"]["status"] == "pending_review"

    dup_del = client.post(
        "/api/v1/passenger/privacy/deletion-request",
        headers=headers,
        json={"request_type": "account_deletion"},
    )
    assert dup_del.status_code == 409

    # Readiness check returns 503 when DB is unreachable and redacts host/error in non-debug non-testing mode
    from app.health import routes as health_routes

    monkeypatch.setattr(
        health_routes,
        "check_db_health",
        lambda: {"connected": False, "host": "internal-db", "port": 3306, "latency_ms": 12.4, "error": {"reason": "secret-dsn"}},
    )
    client.application.config["TESTING"] = False
    client.application.config["DEBUG"] = False
    ready_res = client.get("/api/v1/health/ready")
    assert ready_res.status_code == 503
    db_info = ready_res.get_json()["data"]["database"]
    assert db_info["connected"] is False
    assert "host" not in db_info
    assert db_info["error"] == {"code": "DATABASE_UNAVAILABLE"}
