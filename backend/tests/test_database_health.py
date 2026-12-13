"""Tests for /api/health/database, MySQL error classification, and transient retry handling."""

from app import create_app
from app.database.connection import _classify_mysql_error, _connect_with_retry
import pymysql


def test_database_health_endpoint_connected_and_sanitized(monkeypatch):
    app = create_app("testing")

    def fake_check(config=None):
        return {
            "connected": True,
            "status": "connected",
            "available": True,
            "database_type": "MySQL",
            "host": "127.0.0.1",
            "port": 3306,
            "database": "women_bus_rights",
            "version": "10.4.32-MariaDB",
            "latency_ms": 2.1,
            "last_successful_check": "2026-12-06T05:00:00Z",
        }

    monkeypatch.setattr("app.health.routes.check_db_health", fake_check)
    client = app.test_client()

    for path in ("/api/health/database", "/api/v1/health/database"):
        res = client.get(path)
        assert res.status_code == 200
        body = res.get_json()
        assert body["success"] is True
        data = body["data"]
        assert data["connected"] is True
        assert data["status"] == "connected"
        assert data["available"] is True
        assert data["database_type"] == "MySQL"
        assert data["last_successful_check"] == "2026-12-06T05:00:00Z"
        assert "host" not in data
        assert "port" not in data
        assert "password" not in data


def test_database_health_endpoint_disconnected_returns_503_without_secrets(monkeypatch):
    app = create_app("testing")

    def fake_check_down(config=None):
        return {
            "connected": False,
            "status": "disconnected",
            "available": False,
            "database_type": "MySQL",
            "host": "127.0.0.1",
            "port": 3306,
            "database": "women_bus_rights",
            "latency_ms": 5001.2,
            "last_successful_check": None,
            "error": {
                "code": "DB_SERVER_UNREACHABLE",
                "mysql_code": 2003,
                "message": "MySQL database server is unreachable. Verify that the MySQL service is running.",
            },
        }

    monkeypatch.setattr("app.health.routes.check_db_health", fake_check_down)
    client = app.test_client()

    res = client.get("/api/health/database")
    assert res.status_code == 503
    data = res.get_json()["data"]
    assert data["connected"] is False
    assert data["status"] == "disconnected"
    assert data["available"] is False
    assert data["database_type"] == "MySQL"
    assert data["error"]["code"] == "DB_SERVER_UNREACHABLE"
    assert "host" not in data
    assert "port" not in data
    assert "password" not in data


def test_mysql_error_classification_and_transient_retry(monkeypatch):
    cat, msg = _classify_mysql_error(pymysql.err.OperationalError(2003, "Can't connect"))
    assert cat == "DB_SERVER_UNREACHABLE"
    assert "unreachable" in msg.lower()

    cat_auth, _ = _classify_mysql_error(pymysql.err.OperationalError(1045, "Access denied"))
    assert cat_auth == "DB_AUTH_FAILED"

    attempts = {"count": 0}

    def flaky_connect(**kwargs):
        attempts["count"] += 1
        if attempts["count"] == 1:
            raise pymysql.err.OperationalError(2006, "MySQL server has gone away")
        return object()

    monkeypatch.setattr("app.database.connection.pymysql.connect", flaky_connect)
    monkeypatch.setattr("app.database.connection.time.sleep", lambda _s: None)
    conn = _connect_with_retry({"host": "127.0.0.1"})
    assert conn is not None
    assert attempts["count"] == 2
