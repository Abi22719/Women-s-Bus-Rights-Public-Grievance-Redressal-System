"""MySQL database connection utilities and health diagnostics."""

from contextlib import contextmanager
from datetime import datetime, timezone
import logging
import threading
import time
import pymysql
from pymysql.cursors import DictCursor
from flask import current_app
from app.errors import DatabaseError

logger = logging.getLogger(__name__)
_health_state_lock = threading.Lock()
_last_successful_check: str | None = None

TRANSIENT_MYSQL_CODES = {1040, 2003, 2006, 2013}


def _utc_iso_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _record_db_success() -> str:
    global _last_successful_check
    now_iso = _utc_iso_now()
    with _health_state_lock:
        _last_successful_check = now_iso
    return now_iso


def get_last_successful_check() -> str | None:
    with _health_state_lock:
        return _last_successful_check


def _classify_mysql_error(exc: pymysql.MySQLError) -> tuple[str, str]:
    errno = exc.args[0] if exc.args else None
    mapping = {
        2003: (
            "DB_SERVER_UNREACHABLE",
            "MySQL database server is unreachable. Verify that the MySQL service is running.",
        ),
        1045: (
            "DB_AUTH_FAILED",
            "Database authentication failed. Check the configured database username and password.",
        ),
        1049: (
            "DB_UNKNOWN_DATABASE",
            "Configured database does not exist. Run schema initialization or migrations.",
        ),
        1146: (
            "DB_SCHEMA_MISMATCH",
            "A required database table is missing. Run database migrations.",
        ),
        1054: (
            "DB_SCHEMA_MISMATCH",
            "Database schema is out of date (missing column). Run database migrations.",
        ),
        2006: (
            "DB_CONNECTION_LOST",
            "MySQL server closed the connection unexpectedly. Please retry.",
        ),
        2013: (
            "DB_CONNECTION_LOST",
            "Lost connection to the MySQL server during query execution.",
        ),
        1040: (
            "DB_TOO_MANY_CONNECTIONS",
            "Database connection limit reached. Please try again shortly.",
        ),
    }
    if errno in mapping:
        return mapping[errno]
    return ("DATABASE_ERROR", "Unable to complete database operation.")


def get_db_settings(config=None) -> dict:
    cfg = config or current_app.config
    return {
        "host": cfg["DB_HOST"],
        "port": int(cfg["DB_PORT"]),
        "user": cfg["DB_USER"],
        "password": cfg["DB_PASSWORD"],
        "database": cfg["DB_NAME"],
        "charset": cfg.get("DB_CHARSET", "utf8mb4"),
        "connect_timeout": int(cfg.get("DB_CONNECT_TIMEOUT", 5)),
        "read_timeout": int(cfg.get("DB_READ_TIMEOUT", 10)),
        "write_timeout": int(cfg.get("DB_WRITE_TIMEOUT", 10)),
        "cursorclass": DictCursor,
        "autocommit": False,
    }


def _connect_with_retry(settings: dict, max_attempts: int = 2):
    last_exc = None
    for attempt in range(1, max_attempts + 1):
        try:
            conn = pymysql.connect(**settings)
            _record_db_success()
            return conn
        except pymysql.MySQLError as exc:
            last_exc = exc
            errno = exc.args[0] if exc.args else None
            if attempt < max_attempts and errno in TRANSIENT_MYSQL_CODES:
                logger.warning(
                    "Transient MySQL connection error (code=%s, attempt=%s/%s); retrying briefly.",
                    errno,
                    attempt,
                    max_attempts,
                )
                time.sleep(0.15)
                continue
            raise
    raise last_exc


@contextmanager
def get_db_connection(config=None, include_database: bool = True):
    """Yield a managed PyMySQL connection that commits or rolls back cleanly."""
    settings = get_db_settings(config)
    if not include_database:
        settings.pop("database", None)

    conn = None
    try:
        conn = _connect_with_retry(settings)
        yield conn
        conn.commit()
    except pymysql.MySQLError as exc:
        if conn is not None:
            try:
                conn.rollback()
            except pymysql.MySQLError:
                pass
        errno = exc.args[0] if exc.args else None
        category, safe_message = _classify_mysql_error(exc)
        logger.error("MySQL database failure (code=%s, category=%s)", errno, category)
        raise DatabaseError(
            message=safe_message,
            details={"mysql_code": errno, "category": category},
        ) from exc
    except Exception:
        if conn is not None:
            try:
                conn.rollback()
            except pymysql.MySQLError:
                pass
        raise
    finally:
        if conn is not None:
            try:
                conn.close()
            except pymysql.MySQLError:
                pass


def query_all(sql: str, params: tuple | list | dict | None = None, config=None) -> list[dict]:
    with get_db_connection(config=config) as conn:
        with conn.cursor() as cursor:
            cursor.execute(sql, params or ())
            return list(cursor.fetchall())


def query_one(sql: str, params: tuple | list | dict | None = None, config=None) -> dict | None:
    with get_db_connection(config=config) as conn:
        with conn.cursor() as cursor:
            cursor.execute(sql, params or ())
            return cursor.fetchone()


def execute_write(sql: str, params: tuple | list | dict | None = None, config=None) -> int:
    with get_db_connection(config=config) as conn:
        with conn.cursor() as cursor:
            cursor.execute(sql, params or ())
            return cursor.lastrowid


def run_in_transaction(fn, config=None):
    """Execute a multi-step database callback inside one atomic transaction."""
    with get_db_connection(config=config) as conn:
        with conn.cursor() as cursor:
            return fn(cursor)


def check_db_health(config=None) -> dict:
    """Run a lightweight SELECT 1 + version check and report connection health."""
    started = time.perf_counter()
    cfg = config or current_app.config
    try:
        with get_db_connection(config=cfg) as conn:
            with conn.cursor() as cursor:
                cursor.execute("SELECT 1 AS ok, VERSION() AS version, DATABASE() AS active_db")
                row = cursor.fetchone() or {}
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        checked_at = _record_db_success()
        return {
            "connected": True,
            "status": "connected",
            "available": True,
            "database_type": "MySQL",
            "host": cfg["DB_HOST"],
            "port": int(cfg["DB_PORT"]),
            "database": row.get("active_db") or cfg["DB_NAME"],
            "version": row.get("version"),
            "latency_ms": elapsed_ms,
            "last_successful_check": checked_at,
        }
    except DatabaseError as exc:
        elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
        return {
            "connected": False,
            "status": "disconnected",
            "available": False,
            "database_type": "MySQL",
            "host": cfg["DB_HOST"],
            "port": int(cfg["DB_PORT"]),
            "database": cfg["DB_NAME"],
            "latency_ms": elapsed_ms,
            "last_successful_check": get_last_successful_check(),
            "error": {
                "code": (exc.details or {}).get("category") or "DATABASE_ERROR",
                "mysql_code": (exc.details or {}).get("mysql_code"),
                "message": exc.message,
            },
        }
