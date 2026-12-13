"""Standalone MySQL database connection & schema verification script."""

import argparse
import sys
from pathlib import Path
from app.config import get_config, PROJECT_ROOT
from app.database.connection import check_db_health, get_db_connection


def split_sql_statements(sql_text: str) -> list[str]:
    """Split SQL text on semicolons outside single-quoted or double-quoted literals and comments."""
    statements: list[str] = []
    current: list[str] = []
    in_single = False
    in_double = False
    i = 0
    length = len(sql_text)

    while i < length:
        ch = sql_text[i]
        if not in_single and not in_double and ch == "-" and i + 1 < length and sql_text[i + 1] == "-":
            newline_idx = sql_text.find("\n", i)
            if newline_idx == -1:
                break
            i = newline_idx + 1
            continue

        if ch == "'" and not in_double:
            if in_single and i + 1 < length and sql_text[i + 1] == "'":
                current.append("''")
                i += 2
                continue
            in_single = not in_single
        elif ch == '"' and not in_single:
            in_double = not in_double

        if ch == ";" and not in_single and not in_double:
            stmt = "".join(current).strip()
            if stmt:
                statements.append(stmt)
            current = []
        else:
            current.append(ch)
        i += 1

    trailing = "".join(current).strip()
    if trailing:
        statements.append(trailing)
    return statements


def apply_sql_file(sql_path: Path, cfg_dict: dict) -> None:
    sql_text = sql_path.read_text(encoding="utf-8")
    statements = split_sql_statements(sql_text)
    with get_db_connection(config=cfg_dict, include_database=False) as conn:
        with conn.cursor() as cursor:
            for stmt in statements:
                cursor.execute(stmt)


def ensure_schema_migrations(cfg_dict: dict) -> None:
    """Safely upgrade existing tables with Module 4 & Module 5 columns."""
    with get_db_connection(config=cfg_dict) as conn:
        with conn.cursor() as cursor:
            cursor.execute("SHOW COLUMNS FROM users")
            user_cols = {row["Field"]: row for row in cursor.fetchall()}

            if user_cols.get("email", {}).get("Null") == "NO":
                cursor.execute("ALTER TABLE users MODIFY COLUMN email VARCHAR(180) NULL")
            if "privacy_consent" not in user_cols:
                cursor.execute(
                    "ALTER TABLE users ADD COLUMN privacy_consent TINYINT(1) NOT NULL DEFAULT 0 AFTER preferred_language"
                )
            if "phone_verified" not in user_cols:
                cursor.execute(
                    "ALTER TABLE users ADD COLUMN phone_verified TINYINT(1) NOT NULL DEFAULT 0 AFTER preferred_language"
                )
            if "phone_verified_at" not in user_cols:
                cursor.execute(
                    "ALTER TABLE users ADD COLUMN phone_verified_at TIMESTAMP NULL DEFAULT NULL AFTER phone_verified"
                )
            if "privacy_consent_at" not in user_cols:
                cursor.execute(
                    "ALTER TABLE users ADD COLUMN privacy_consent_at TIMESTAMP NULL DEFAULT NULL AFTER privacy_consent"
                )
            if "last_login_at" not in user_cols:
                cursor.execute(
                    "ALTER TABLE users ADD COLUMN last_login_at TIMESTAMP NULL DEFAULT NULL AFTER privacy_consent_at"
                )

            cursor.execute("SHOW INDEX FROM users WHERE Key_name = 'uq_users_phone'")
            if not cursor.fetchone():
                cursor.execute("ALTER TABLE users ADD UNIQUE KEY uq_users_phone (phone)")

            cursor.execute("SHOW COLUMNS FROM complaints")
            complaint_cols = {row["Field"]: row for row in cursor.fetchall()}
            if complaint_cols.get("tracking_code", {}).get("Null") == "NO":
                cursor.execute("ALTER TABLE complaints MODIFY COLUMN tracking_code VARCHAR(32) NULL")
            if "idempotency_key" not in complaint_cols:
                cursor.execute("ALTER TABLE complaints ADD COLUMN idempotency_key VARCHAR(64) NULL AFTER tracking_code")
            for col_name, col_def in (
                ("reporter_name", "VARCHAR(120) NULL AFTER reporter_user_id"),
                ("reporter_phone", "VARCHAR(20) NULL AFTER reporter_name"),
                ("reporter_email", "VARCHAR(180) NULL AFTER reporter_phone"),
                ("district", "VARCHAR(80) NULL AFTER route_number"),
                ("town_area", "VARCHAR(120) NULL AFTER district"),
                ("latitude", "DECIMAL(9,6) NULL AFTER boarding_stop"),
                ("longitude", "DECIMAL(9,6) NULL AFTER latitude"),
                ("location_source", "ENUM('gps', 'manual', 'none') NOT NULL DEFAULT 'manual' AFTER longitude"),
                ("location_consent", "TINYINT(1) NOT NULL DEFAULT 0 AFTER location_source"),
            ):
                if col_name not in complaint_cols:
                    cursor.execute(f"ALTER TABLE complaints ADD COLUMN {col_name} {col_def}")
            cursor.execute("SHOW INDEX FROM complaints WHERE Key_name = 'uq_complaints_idempotency'")
            if not cursor.fetchone():
                cursor.execute("ALTER TABLE complaints ADD UNIQUE KEY uq_complaints_idempotency (idempotency_key)")
            status_type = str(complaint_cols.get("status", {}).get("Type", "")).lower()
            if "rejected" not in status_type or "received" not in status_type or "closed" not in status_type:
                cursor.execute(
                    "ALTER TABLE complaints MODIFY COLUMN status "
                    "ENUM('submitted', 'received', 'under_review', 'assigned', 'investigation', 'action_taken', 'resolved', 'closed', 'rejected', 'urgent') "
                    "NOT NULL DEFAULT 'submitted'"
                )

            if "assigned_at" not in complaint_cols:
                cursor.execute(
                    "ALTER TABLE complaints ADD COLUMN assigned_at TIMESTAMP NULL DEFAULT NULL AFTER is_anonymous"
                )
            if "officer_accepted_at" not in complaint_cols:
                cursor.execute(
                    "ALTER TABLE complaints ADD COLUMN officer_accepted_at TIMESTAMP NULL DEFAULT NULL AFTER assigned_at"
                )
            if "investigation_findings" not in complaint_cols:
                cursor.execute(
                    "ALTER TABLE complaints ADD COLUMN investigation_findings TEXT NULL AFTER officer_accepted_at"
                )
            if "action_taken_summary" not in complaint_cols:
                cursor.execute(
                    "ALTER TABLE complaints ADD COLUMN action_taken_summary TEXT NULL AFTER investigation_findings"
                )
            if "info_requested_at" not in complaint_cols:
                cursor.execute(
                    "ALTER TABLE complaints ADD COLUMN info_requested_at TIMESTAMP NULL DEFAULT NULL AFTER action_taken_summary"
                )
            if "info_request_note" not in complaint_cols:
                cursor.execute(
                    "ALTER TABLE complaints ADD COLUMN info_request_note TEXT NULL AFTER info_requested_at"
                )
            if "closure_reason" not in complaint_cols:
                cursor.execute(
                    "ALTER TABLE complaints ADD COLUMN closure_reason VARCHAR(500) NULL AFTER info_request_note"
                )

            cursor.execute("SHOW COLUMNS FROM complaint_updates")
            upd_cols = {row["Field"]: row for row in cursor.fetchall()}
            if "entry_kind" not in upd_cols:
                cursor.execute(
                    "ALTER TABLE complaint_updates ADD COLUMN entry_kind VARCHAR(32) NOT NULL DEFAULT 'status_update' AFTER new_status"
                )
            if "is_internal" not in upd_cols:
                cursor.execute(
                    "ALTER TABLE complaint_updates ADD COLUMN is_internal TINYINT(1) NOT NULL DEFAULT 0 AFTER remarks"
                )

            cursor.execute("SHOW COLUMNS FROM complaint_evidence")
            ev_cols = {row["Field"]: row for row in cursor.fetchall()}
            if "media_kind" not in ev_cols:
                cursor.execute(
                    "ALTER TABLE complaint_evidence ADD COLUMN media_kind "
                    "ENUM('photo', 'video', 'audio', 'document') NOT NULL DEFAULT 'document' AFTER file_type"
                )
            if "storage_path" not in ev_cols:
                cursor.execute(
                    "ALTER TABLE complaint_evidence ADD COLUMN storage_path VARCHAR(512) NULL AFTER file_size_bytes"
                )
            if "sha256_hash" not in ev_cols:
                cursor.execute(
                    "ALTER TABLE complaint_evidence ADD COLUMN sha256_hash CHAR(64) NULL AFTER storage_path"
                )
            if "scan_status" not in ev_cols:
                cursor.execute(
                    "ALTER TABLE complaint_evidence ADD COLUMN scan_status "
                    "ENUM('clean', 'pending', 'skipped', 'blocked') NOT NULL DEFAULT 'clean' AFTER sha256_hash"
                )

            cursor.execute("SHOW COLUMNS FROM ai_triage_logs")
            ai_cols = {row["Field"]: row for row in cursor.fetchall()}
            for col_name, col_def in (
                ("extracted_keywords", "TEXT NULL AFTER language_detected"),
                ("ai_summary", "TEXT NULL AFTER extracted_keywords"),
                ("final_category", "VARCHAR(64) NULL AFTER model_version"),
                ("human_decision", "ENUM('pending', 'confirmed', 'overridden') NOT NULL DEFAULT 'pending' AFTER final_category"),
                ("reviewer_user_id", "BIGINT UNSIGNED NULL AFTER human_decision"),
                ("review_remarks", "TEXT NULL AFTER reviewer_user_id"),
                ("reviewed_at", "TIMESTAMP NULL DEFAULT NULL AFTER review_remarks"),
            ):
                if col_name not in ai_cols:
                    cursor.execute(f"ALTER TABLE ai_triage_logs ADD COLUMN {col_name} {col_def}")

            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS complaint_recurrence_reviews (
                  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                  cluster_key VARCHAR(128) NOT NULL,
                  cluster_type VARCHAR(32) NOT NULL DEFAULT 'similarity',
                  complaint_codes_json TEXT NOT NULL,
                  decision ENUM('pending', 'confirmed_related', 'separated_unrelated') NOT NULL DEFAULT 'pending',
                  review_notes TEXT NULL,
                  reviewer_user_id BIGINT UNSIGNED NULL,
                  reviewed_at TIMESTAMP NULL DEFAULT NULL,
                  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                  PRIMARY KEY (id),
                  UNIQUE KEY uq_recurrence_cluster_key (cluster_key)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS notifications (
                  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                  recipient_user_id BIGINT UNSIGNED NOT NULL,
                  recipient_role ENUM('citizen', 'officer', 'admin') NOT NULL DEFAULT 'citizen',
                  complaint_id BIGINT UNSIGNED NULL,
                  tracking_code VARCHAR(32) NULL,
                  event_type VARCHAR(64) NOT NULL,
                  title VARCHAR(160) NOT NULL,
                  preview_text VARCHAR(255) NOT NULL,
                  dedup_key VARCHAR(128) NOT NULL,
                  is_read TINYINT(1) NOT NULL DEFAULT 0,
                  read_at TIMESTAMP NULL DEFAULT NULL,
                  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                  PRIMARY KEY (id),
                  UNIQUE KEY uq_notif_recipient_dedup (recipient_user_id, dedup_key),
                  KEY idx_notif_recipient_read (recipient_user_id, is_read)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS notification_deliveries (
                  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                  notification_id BIGINT UNSIGNED NOT NULL,
                  channel ENUM('in_app', 'email', 'sms') NOT NULL,
                  status ENUM('delivered', 'failed', 'skipped_disabled', 'skipped_unconfigured') NOT NULL DEFAULT 'delivered',
                  provider_name VARCHAR(64) NOT NULL DEFAULT 'in_app_db',
                  error_message VARCHAR(255) NULL,
                  attempted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                  PRIMARY KEY (id),
                  KEY idx_delivery_notif (notification_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS notification_preferences (
                  user_id BIGINT UNSIGNED NOT NULL,
                  in_app_enabled TINYINT(1) NOT NULL DEFAULT 1,
                  email_enabled TINYINT(1) NOT NULL DEFAULT 1,
                  sms_enabled TINYINT(1) NOT NULL DEFAULT 0,
                  status_updates_enabled TINYINT(1) NOT NULL DEFAULT 1,
                  escalation_alerts_enabled TINYINT(1) NOT NULL DEFAULT 1,
                  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                  PRIMARY KEY (user_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS escalation_rules (
                  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                  rule_code VARCHAR(64) NOT NULL,
                  rule_name VARCHAR(160) NOT NULL,
                  trigger_condition ENUM('unassigned_hours', 'pending_investigation_hours', 'overdue_hours') NOT NULL,
                  threshold_hours INT UNSIGNED NOT NULL DEFAULT 24,
                  target_role ENUM('admin', 'officer') NOT NULL DEFAULT 'admin',
                  is_active TINYINT(1) NOT NULL DEFAULT 1,
                  service_policy_note VARCHAR(255) NULL,
                  updated_by BIGINT UNSIGNED NULL,
                  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                  PRIMARY KEY (id),
                  UNIQUE KEY uq_escalation_rule_code (rule_code)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS otp_verifications (
                  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                  phone VARCHAR(20) NOT NULL,
                  purpose ENUM('register', 'login', 'verify') NOT NULL DEFAULT 'register',
                  otp_hash CHAR(64) NOT NULL,
                  verified_token_hash CHAR(64) NULL DEFAULT NULL,
                  attempts INT UNSIGNED NOT NULL DEFAULT 0,
                  max_attempts INT UNSIGNED NOT NULL DEFAULT 5,
                  expires_at DATETIME NOT NULL,
                  verified_at DATETIME NULL DEFAULT NULL,
                  consumed_at DATETIME NULL DEFAULT NULL,
                  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                  PRIMARY KEY (id),
                  KEY idx_otp_phone_purpose (phone, purpose, expires_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS privacy_requests (
                  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                  user_id BIGINT UNSIGNED NOT NULL,
                  request_type ENUM('data_export', 'account_deletion', 'anonymization') NOT NULL,
                  status ENUM('pending_review', 'completed', 'rejected') NOT NULL DEFAULT 'pending_review',
                  reason VARCHAR(500) NULL,
                  reviewer_note VARCHAR(255) NULL,
                  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                  resolved_at TIMESTAMP NULL DEFAULT NULL,
                  PRIMARY KEY (id),
                  KEY idx_privacy_user (user_id),
                  CONSTRAINT fk_privacy_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )


def main() -> int:
    parser = argparse.ArgumentParser(description="Test MySQL connection for Women's Bus Rights Portal.")
    parser.add_argument("--init", action="store_true", help="Apply database/schema.sql and database/seed.sql first.")
    parser.add_argument(
        "--migrate",
        action="store_true",
        help="Run safe non-destructive schema migrations without modifying or resetting existing rows.",
    )
    args = parser.parse_args()

    cfg_obj = get_config()
    cfg_dict = {key: getattr(cfg_obj, key) for key in dir(cfg_obj) if key.isupper()}

    if args.init:
        schema_file = PROJECT_ROOT / "database" / "schema.sql"
        seed_file = PROJECT_ROOT / "database" / "seed.sql"
        print(f"Applying schema: {schema_file}")
        apply_sql_file(schema_file, cfg_dict)
        ensure_schema_migrations(cfg_dict)
        print(f"Applying seed data: {seed_file}")
        apply_sql_file(seed_file, cfg_dict)
    elif args.migrate:
        print("Running safe non-destructive schema migrations...")
        ensure_schema_migrations(cfg_dict)

    result = check_db_health(config=cfg_dict)
    if result["connected"]:
        print(
            f"[OK] Connected to MySQL {result['version']} "
            f"on {result['host']}:{result['port']} (db={result['database']}, {result['latency_ms']} ms)"
        )
        with get_db_connection(config=cfg_dict) as conn:
            with conn.cursor() as cursor:
                cursor.execute("SHOW TABLES")
                tables = [list(row.values())[0] for row in cursor.fetchall()]
                print(f"[OK] Tables present ({len(tables)}): {', '.join(tables) if tables else 'none'}")
        return 0

    print(f"[FAIL] Could not connect to MySQL on {result['host']}:{result['port']} (db={result['database']})")
    print(f"Details: {result.get('error')}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
