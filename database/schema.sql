-- ==============================================================================
-- Women's Bus Rights Portal - MySQL Schema (Module 4 Auth & Core Tables)
-- Charset: utf8mb4 for full Tamil (தமிழ்) and English support
-- ==============================================================================

CREATE DATABASE IF NOT EXISTS `women_bus_rights`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `women_bus_rights`;

CREATE TABLE IF NOT EXISTS `users` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `full_name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(180) NULL,
  `phone` VARCHAR(20) NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` ENUM('citizen', 'officer', 'admin') NOT NULL DEFAULT 'citizen',
  `depot_code` VARCHAR(40) NULL,
  `preferred_language` ENUM('en', 'ta') NOT NULL DEFAULT 'en',
  `phone_verified` TINYINT(1) NOT NULL DEFAULT 0,
  `phone_verified_at` TIMESTAMP NULL DEFAULT NULL,
  `privacy_consent` TINYINT(1) NOT NULL DEFAULT 0,
  `privacy_consent_at` TIMESTAMP NULL DEFAULT NULL,
  `last_login_at` TIMESTAMP NULL DEFAULT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_email` (`email`),
  UNIQUE KEY `uq_users_phone` (`phone`),
  KEY `idx_users_role` (`role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_sessions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `token_jti` VARCHAR(64) NOT NULL,
  `remember_me` TINYINT(1) NOT NULL DEFAULT 0,
  `ip_address` VARCHAR(45) NULL,
  `user_agent` VARCHAR(255) NULL,
  `expires_at` DATETIME NOT NULL,
  `revoked_at` DATETIME NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_sessions_jti` (`token_jti`),
  KEY `idx_sessions_user` (`user_id`),
  CONSTRAINT `fk_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `password_reset_tokens` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `used_at` DATETIME NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_reset_token_hash` (`token_hash`),
  KEY `idx_reset_user` (`user_id`),
  CONSTRAINT `fk_reset_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `otp_verifications` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `phone` VARCHAR(20) NOT NULL,
  `purpose` ENUM('register', 'login', 'verify') NOT NULL DEFAULT 'register',
  `otp_hash` CHAR(64) NOT NULL,
  `verified_token_hash` CHAR(64) NULL DEFAULT NULL,
  `attempts` INT UNSIGNED NOT NULL DEFAULT 0,
  `max_attempts` INT UNSIGNED NOT NULL DEFAULT 5,
  `expires_at` DATETIME NOT NULL,
  `verified_at` DATETIME NULL DEFAULT NULL,
  `consumed_at` DATETIME NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_otp_phone_purpose` (`phone`, `purpose`, `expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `login_attempts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `identifier` VARCHAR(180) NOT NULL,
  `ip_address` VARCHAR(45) NOT NULL,
  `succeeded` TINYINT(1) NOT NULL DEFAULT 0,
  `attempted_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_attempts_lookup` (`identifier`, `ip_address`, `attempted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `bus_routes` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `route_number` VARCHAR(32) NOT NULL,
  `depot_name` VARCHAR(120) NOT NULL,
  `origin_stop` VARCHAR(150) NOT NULL,
  `destination_stop` VARCHAR(150) NOT NULL,
  `is_pink_free_service` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_bus_routes_number_depot` (`route_number`, `depot_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `mapped_bus_stops` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `stop_name` VARCHAR(150) NOT NULL,
  `town_area` VARCHAR(120) NOT NULL,
  `district` VARCHAR(80) NOT NULL,
  `latitude` DECIMAL(9,6) NOT NULL,
  `longitude` DECIMAL(9,6) NOT NULL,
  `is_reference_only` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_stop_name_district` (`stop_name`, `district`),
  KEY `idx_stops_district` (`district`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `complaints` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tracking_code` VARCHAR(32) NULL,
  `idempotency_key` VARCHAR(64) NULL,
  `reporter_user_id` BIGINT UNSIGNED NULL,
  `reporter_name` VARCHAR(120) NULL,
  `reporter_phone` VARCHAR(20) NULL,
  `reporter_email` VARCHAR(180) NULL,
  `assigned_officer_id` BIGINT UNSIGNED NULL,
  `route_id` BIGINT UNSIGNED NULL,
  `bus_registration` VARCHAR(40) NULL,
  `route_number` VARCHAR(32) NOT NULL,
  `district` VARCHAR(80) NULL,
  `town_area` VARCHAR(120) NULL,
  `boarding_stop` VARCHAR(150) NOT NULL,
  `latitude` DECIMAL(9,6) NULL,
  `longitude` DECIMAL(9,6) NULL,
  `location_source` ENUM('gps', 'manual', 'none') NOT NULL DEFAULT 'manual',
  `location_consent` TINYINT(1) NOT NULL DEFAULT 0,
  `incident_time` DATETIME NOT NULL,
  `category` VARCHAR(64) NOT NULL,
  `priority` ENUM('low', 'medium', 'high', 'critical') NOT NULL DEFAULT 'medium',
  `status` ENUM('submitted', 'received', 'under_review', 'assigned', 'investigation', 'action_taken', 'resolved', 'closed', 'rejected', 'urgent') NOT NULL DEFAULT 'submitted',
  `language_code` ENUM('en', 'ta') NOT NULL DEFAULT 'en',
  `description` TEXT NOT NULL,
  `is_anonymous` TINYINT(1) NOT NULL DEFAULT 0,
  `assigned_at` TIMESTAMP NULL DEFAULT NULL,
  `officer_accepted_at` TIMESTAMP NULL DEFAULT NULL,
  `investigation_findings` TEXT NULL,
  `action_taken_summary` TEXT NULL,
  `info_requested_at` TIMESTAMP NULL DEFAULT NULL,
  `info_request_note` TEXT NULL,
  `closure_reason` VARCHAR(500) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_complaints_tracking_code` (`tracking_code`),
  UNIQUE KEY `uq_complaints_idempotency` (`idempotency_key`),
  KEY `idx_complaints_status` (`status`),
  KEY `idx_complaints_category` (`category`),
  KEY `idx_complaints_assigned` (`assigned_officer_id`),
  CONSTRAINT `fk_complaints_reporter` FOREIGN KEY (`reporter_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_complaints_officer` FOREIGN KEY (`assigned_officer_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_complaints_route` FOREIGN KEY (`route_id`) REFERENCES `bus_routes` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `complaint_updates` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` BIGINT UNSIGNED NOT NULL,
  `actor_user_id` BIGINT UNSIGNED NULL,
  `previous_status` VARCHAR(32) NULL,
  `new_status` VARCHAR(32) NOT NULL,
  `entry_kind` VARCHAR(32) NOT NULL DEFAULT 'status_update',
  `remarks` TEXT NOT NULL,
  `is_internal` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_updates_complaint` (`complaint_id`),
  CONSTRAINT `fk_updates_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_updates_actor` FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `complaint_evidence` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` BIGINT UNSIGNED NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `file_type` VARCHAR(80) NOT NULL DEFAULT 'document',
  `media_kind` ENUM('photo', 'video', 'audio', 'document') NOT NULL DEFAULT 'document',
  `file_size_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `storage_path` VARCHAR(512) NULL,
  `sha256_hash` CHAR(64) NULL,
  `scan_status` ENUM('clean', 'pending', 'skipped', 'blocked') NOT NULL DEFAULT 'clean',
  `notes` VARCHAR(255) NULL,
  `uploaded_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_evidence_complaint` (`complaint_id`),
  CONSTRAINT `fk_evidence_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `complaint_drafts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `current_step` TINYINT UNSIGNED NOT NULL DEFAULT 1,
  `draft_json` LONGTEXT NOT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_draft_user` (`user_id`),
  CONSTRAINT `fk_draft_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ai_triage_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` BIGINT UNSIGNED NULL,
  `suggested_category` VARCHAR(64) NOT NULL,
  `suggested_priority` ENUM('low', 'medium', 'high', 'critical') NOT NULL,
  `confidence_score` DECIMAL(4,3) NOT NULL DEFAULT 0.000,
  `language_detected` VARCHAR(16) NOT NULL DEFAULT 'en',
  `extracted_keywords` TEXT NULL,
  `ai_summary` TEXT NULL,
  `model_version` VARCHAR(64) NOT NULL,
  `final_category` VARCHAR(64) NULL,
  `human_decision` ENUM('pending', 'confirmed', 'overridden') NOT NULL DEFAULT 'pending',
  `reviewer_user_id` BIGINT UNSIGNED NULL,
  `review_remarks` TEXT NULL,
  `reviewed_at` TIMESTAMP NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ai_complaint` (`complaint_id`),
  CONSTRAINT `fk_ai_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ai_reviewer` FOREIGN KEY (`reviewer_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `voice_transcripts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id` BIGINT UNSIGNED NULL,
  `language_code` VARCHAR(16) NOT NULL DEFAULT 'ta-IN',
  `transcript_text` TEXT NOT NULL,
  `duration_seconds` INT UNSIGNED NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_voice_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Module 9: Monotonic per-year counter and immutable issued-ID ledger (prevents reuse even after deletion)
CREATE TABLE IF NOT EXISTS `complaint_id_counters` (
  `seq_year` SMALLINT UNSIGNED NOT NULL,
  `last_seq` BIGINT UNSIGNED NOT NULL DEFAULT 100000,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`seq_year`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `complaint_id_registry` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `complaint_id_code` VARCHAR(32) NOT NULL,
  `seq_year` SMALLINT UNSIGNED NOT NULL,
  `seq_number` BIGINT UNSIGNED NOT NULL,
  `complaint_row_id` BIGINT UNSIGNED NULL,
  `reporter_user_id` BIGINT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_registry_code` (`complaint_id_code`),
  UNIQUE KEY `uq_registry_year_seq` (`seq_year`, `seq_number`),
  KEY `idx_registry_complaint` (`complaint_row_id`),
  CONSTRAINT `fk_registry_complaint` FOREIGN KEY (`complaint_row_id`) REFERENCES `complaints` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_registry_reporter` FOREIGN KEY (`reporter_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Module 11: Administrative audit trail & configurable portal settings
CREATE TABLE IF NOT EXISTS `admin_audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `actor_user_id` BIGINT UNSIGNED NULL,
  `action_type` VARCHAR(64) NOT NULL,
  `target_type` VARCHAR(48) NOT NULL,
  `target_id` VARCHAR(64) NOT NULL,
  `summary` VARCHAR(255) NOT NULL,
  `details_json` TEXT NULL,
  `ip_address` VARCHAR(64) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_audit_action` (`action_type`),
  KEY `idx_audit_created` (`created_at`),
  CONSTRAINT `fk_audit_actor` FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `admin_settings` (
  `setting_key` VARCHAR(64) NOT NULL,
  `setting_value` VARCHAR(255) NOT NULL,
  `updated_by` BIGINT UNSIGNED NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`setting_key`),
  CONSTRAINT `fk_settings_user` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Module 14: Admin human-review decisions for AI-detected repeated / similar complaint groups
CREATE TABLE IF NOT EXISTS `complaint_recurrence_reviews` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `cluster_key` VARCHAR(128) NOT NULL,
  `cluster_type` VARCHAR(32) NOT NULL DEFAULT 'similarity',
  `complaint_codes_json` TEXT NOT NULL,
  `decision` ENUM('pending', 'confirmed_related', 'separated_unrelated') NOT NULL DEFAULT 'pending',
  `review_notes` TEXT NULL,
  `reviewer_user_id` BIGINT UNSIGNED NULL,
  `reviewed_at` TIMESTAMP NULL DEFAULT NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_recurrence_cluster_key` (`cluster_key`),
  CONSTRAINT `fk_recurrence_reviewer` FOREIGN KEY (`reviewer_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Module 16: Multi-channel notifications, delivery tracking, preferences, and documented escalation rules
CREATE TABLE IF NOT EXISTS `notifications` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `recipient_user_id` BIGINT UNSIGNED NOT NULL,
  `recipient_role` ENUM('citizen', 'officer', 'admin') NOT NULL DEFAULT 'citizen',
  `complaint_id` BIGINT UNSIGNED NULL,
  `tracking_code` VARCHAR(32) NULL,
  `event_type` VARCHAR(64) NOT NULL,
  `title` VARCHAR(160) NOT NULL,
  `preview_text` VARCHAR(255) NOT NULL,
  `dedup_key` VARCHAR(128) NOT NULL,
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `read_at` TIMESTAMP NULL DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_notif_recipient_dedup` (`recipient_user_id`, `dedup_key`),
  KEY `idx_notif_recipient_read` (`recipient_user_id`, `is_read`),
  CONSTRAINT `fk_notif_user` FOREIGN KEY (`recipient_user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_notif_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notification_deliveries` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `notification_id` BIGINT UNSIGNED NOT NULL,
  `channel` ENUM('in_app', 'email', 'sms') NOT NULL,
  `status` ENUM('delivered', 'failed', 'skipped_disabled', 'skipped_unconfigured') NOT NULL DEFAULT 'delivered',
  `provider_name` VARCHAR(64) NOT NULL DEFAULT 'in_app_db',
  `error_message` VARCHAR(255) NULL,
  `attempted_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_delivery_notif` (`notification_id`),
  CONSTRAINT `fk_delivery_notif` FOREIGN KEY (`notification_id`) REFERENCES `notifications` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notification_preferences` (
  `user_id` BIGINT UNSIGNED NOT NULL,
  `in_app_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `email_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `sms_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `status_updates_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `escalation_alerts_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_notif_pref_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `escalation_rules` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `rule_code` VARCHAR(64) NOT NULL,
  `rule_name` VARCHAR(160) NOT NULL,
  `trigger_condition` ENUM('unassigned_hours', 'pending_investigation_hours', 'overdue_hours') NOT NULL,
  `threshold_hours` INT UNSIGNED NOT NULL DEFAULT 24,
  `target_role` ENUM('admin', 'officer') NOT NULL DEFAULT 'admin',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `service_policy_note` VARCHAR(255) NULL,
  `updated_by` BIGINT UNSIGNED NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_escalation_rule_code` (`rule_code`),
  CONSTRAINT `fk_escalation_admin` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Module 18: User privacy data export and account deletion / anonymization requests
CREATE TABLE IF NOT EXISTS `privacy_requests` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `request_type` ENUM('data_export', 'account_deletion', 'anonymization') NOT NULL,
  `status` ENUM('pending_review', 'completed', 'rejected') NOT NULL DEFAULT 'pending_review',
  `reason` VARCHAR(500) NULL,
  `reviewer_note` VARCHAR(255) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `resolved_at` TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_privacy_user` (`user_id`),
  CONSTRAINT `fk_privacy_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Module 3 & 4 Upgrades: Government Department Routing, Official Channel Integration & Overdue Escalation
CREATE TABLE IF NOT EXISTS `complaint_department_routing` (
  `complaint_id` BIGINT UNSIGNED NOT NULL,
  `tracking_code` VARCHAR(32) NOT NULL,
  `bus_operator` VARCHAR(80) NULL,
  `department_code` VARCHAR(64) NOT NULL,
  `department_name` VARCHAR(160) NOT NULL,
  `authority_office` VARCHAR(160) NOT NULL,
  `official_channels_json` TEXT NULL,
  `external_integration_available` TINYINT(1) NOT NULL DEFAULT 0,
  `external_submission_confirmed` TINYINT(1) NOT NULL DEFAULT 0,
  `external_channel` VARCHAR(64) NULL,
  `external_reference_number` VARCHAR(80) NULL,
  `external_notes` VARCHAR(500) NULL,
  `external_confirmed_at` TIMESTAMP NULL DEFAULT NULL,
  `external_confirmed_by` BIGINT UNSIGNED NULL,
  `escalated_at` TIMESTAMP NULL DEFAULT NULL,
  `escalation_reason` VARCHAR(500) NULL,
  `escalated_by` BIGINT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`complaint_id`),
  UNIQUE KEY `uq_cdr_tracking_code` (`tracking_code`),
  KEY `idx_cdr_dept_code` (`department_code`),
  CONSTRAINT `fk_cdr_complaint` FOREIGN KEY (`complaint_id`) REFERENCES `complaints` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
