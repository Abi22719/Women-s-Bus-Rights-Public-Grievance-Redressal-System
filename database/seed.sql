-- ==============================================================================
-- Women's Bus Rights Portal - Seed Data (Module 4 Auth + Module 5 Dashboard)
-- Dev test passwords:
--   admin@womenbusrights.org   / 9840011223 -> Admin@1234
--   officer@womenbusrights.org / 9840044556 -> Officer@1234
--   citizen@womenbusrights.org / 9840077889 -> Citizen@1234
--   divya@womenbusrights.org   / 9840099001 -> Citizen@1234
-- ==============================================================================

USE `women_bus_rights`;

INSERT IGNORE INTO `bus_routes` (`route_number`, `depot_name`, `origin_stop`, `destination_stop`, `is_pink_free_service`)
VALUES
  ('21G', 'Tambaram Depot', 'Tambaram', 'Broadway', 1),
  ('27B', 'Koyambedu Depot', 'CMBT Koyambedu', 'Anna Square', 1),
  ('47A', 'Avadi Depot', 'Avadi', 'Besant Nagar', 1),
  ('101', 'Central Depot', 'Thiruvottiyur', 'Poonamallee', 1);

INSERT IGNORE INTO `mapped_bus_stops` (`stop_name`, `town_area`, `district`, `latitude`, `longitude`, `is_reference_only`)
VALUES
  ('Guindy Race Course', 'Guindy', 'Chennai', 13.006700, 80.220600, 1),
  ('Koyambedu CMBT', 'Koyambedu', 'Chennai', 13.069400, 80.205400, 1),
  ('Vadapalani Signal', 'Vadapalani', 'Chennai', 13.050000, 80.212100, 1),
  ('Anna Nagar Roundtana', 'Anna Nagar', 'Chennai', 13.084600, 80.217800, 1),
  ('Tambaram Sanatorium', 'Tambaram', 'Chengalpattu', 12.936900, 80.130400, 1),
  ('Avadi Market', 'Avadi', 'Tiruvallur', 13.114300, 80.109800, 1),
  ('Periyar Bus Stand', 'Periyar', 'Madurai', 9.914500, 78.111200, 1),
  ('Gandhipuram Town Bus Stand', 'Gandhipuram', 'Coimbatore', 11.018300, 76.968500, 1),
  ('Chatram Bus Stand', 'Thillai Nagar', 'Tiruchirappalli', 10.829400, 78.693300, 1),
  ('Salem New Bus Stand', 'Meyyanur', 'Salem', 11.674600, 78.133700, 1);

INSERT INTO `users` (
  `full_name`, `email`, `phone`, `password_hash`, `role`, `depot_code`,
  `preferred_language`, `privacy_consent`, `privacy_consent_at`
)
VALUES
  (
    'Kavitha Sundaram',
    'admin@womenbusrights.org',
    '9840011223',
    'scrypt:32768:8:1$I6tPGA8v1fmeGmBi$e97b28f22ae09ddf0731ee9843b606004302e028e975ef233bb575bbbe46951f98dd4990c1e639cab4b52ad6de2619f39e4441fe843e3cb8101be9c41cafecaa',
    'admin',
    'HQ-01',
    'ta',
    1,
    CURRENT_TIMESTAMP
  ),
  (
    'Meenakshi Raman',
    'officer@womenbusrights.org',
    '9840044556',
    'scrypt:32768:8:1$qh3gTCX7leQaUMMd$4114afb3438280dc2336007014e7a78f743034a2a83964a37533bad95944d49dc4d647cacc462e51c660f56767dd86f8f364a3db50766f06ee09171bf1438d2a',
    'officer',
    'TBM-04',
    'ta',
    1,
    CURRENT_TIMESTAMP
  ),
  (
    'Ananya Krishnan',
    'citizen@womenbusrights.org',
    '9840077889',
    'scrypt:32768:8:1$RaZTGEREtLlzJTX7$10c6926d6b540189caabafd9d67242f662944f6c52fe86e81baca0c20f45e221c37e371e6c426cbfb43eb86e28c83d0cabd4510aef765e1a0b36236fe35cd5f0',
    'citizen',
    NULL,
    'en',
    1,
    CURRENT_TIMESTAMP
  ),
  (
    'Divya Subramanian',
    'divya@womenbusrights.org',
    '9840099001',
    'scrypt:32768:8:1$RaZTGEREtLlzJTX7$10c6926d6b540189caabafd9d67242f662944f6c52fe86e81baca0c20f45e221c37e371e6c426cbfb43eb86e28c83d0cabd4510aef765e1a0b36236fe35cd5f0',
    'citizen',
    NULL,
    'ta',
    1,
    CURRENT_TIMESTAMP
  )
ON DUPLICATE KEY UPDATE
  `password_hash` = VALUES(`password_hash`),
  `phone` = VALUES(`phone`),
  `privacy_consent` = 1,
  `privacy_consent_at` = COALESCE(`privacy_consent_at`, CURRENT_TIMESTAMP);

INSERT INTO `complaints` (
  `tracking_code`, `reporter_user_id`, `assigned_officer_id`, `route_id`,
  `bus_registration`, `route_number`, `district`, `boarding_stop`, `incident_time`,
  `category`, `priority`, `status`, `language_code`, `description`, `is_anonymous`
)
VALUES
  (
    'WBR-2026-0001',
    (SELECT `id` FROM `users` WHERE `email` = 'citizen@womenbusrights.org' LIMIT 1),
    (SELECT `id` FROM `users` WHERE `email` = 'officer@womenbusrights.org' LIMIT 1),
    (SELECT `id` FROM `bus_routes` WHERE `route_number` = '21G' LIMIT 1),
    'TN-01-N-4821', '21G', 'Chennai', 'Guindy Race Course', '2026-12-01 08:45:00',
    'free_bus_refusal', 'high', 'investigation', 'en',
    'Conductor refused to issue zero-ticket for morning commute despite pink service signage.', 0
  ),
  (
    'WBR-2026-0002',
    NULL,
    (SELECT `id` FROM `users` WHERE `email` = 'officer@womenbusrights.org' LIMIT 1),
    (SELECT `id` FROM `bus_routes` WHERE `route_number` = '27B' LIMIT 1),
    'TN-01-N-3190', '27B', 'Chennai', 'Vadapalani Signal', '2026-12-01 18:20:00',
    'bus_skip', 'medium', 'under_review', 'ta',
    'பெண்கள் பயணிகள் காத்திருந்தும் பேருந்து நிறுத்தத்தில் நிற்காமல் சென்றது.', 1
  ),
  (
    'WBR-2026-0003',
    (SELECT `id` FROM `users` WHERE `email` = 'citizen@womenbusrights.org' LIMIT 1),
    (SELECT `id` FROM `users` WHERE `email` = 'officer@womenbusrights.org' LIMIT 1),
    (SELECT `id` FROM `bus_routes` WHERE `route_number` = '47A' LIMIT 1),
    'TN-01-N-5512', '47A', 'Chennai', 'Anna Nagar Roundtana', '2026-11-30 17:10:00',
    'seat_denial', 'low', 'resolved', 'en',
    'Reserved front-row women seats were occupied; depot supervisor briefed crew after verification.', 0
  ),
  (
    'WBR-2026-0004',
    (SELECT `id` FROM `users` WHERE `email` = 'divya@womenbusrights.org' LIMIT 1),
    (SELECT `id` FROM `users` WHERE `email` = 'officer@womenbusrights.org' LIMIT 1),
    (SELECT `id` FROM `bus_routes` WHERE `route_number` = '101' LIMIT 1),
    'TN-01-N-7744', '101', 'Tiruvallur', 'Avadi Market', '2026-12-02 19:15:00',
    'safety_lighting', 'high', 'submitted', 'ta',
    'மாலை நேரத்தில் பேருந்து நிறுத்த விளக்குகள் செயல்படவில்லை.', 0
  )
ON DUPLICATE KEY UPDATE
  `district` = COALESCE(`district`, VALUES(`district`)),
  `status` = VALUES(`status`);

INSERT IGNORE INTO `complaint_evidence` (`id`, `complaint_id`, `file_name`, `file_type`, `file_size_bytes`, `notes`)
VALUES
  (
    1,
    (SELECT `id` FROM `complaints` WHERE `tracking_code` = 'WBR-2026-0001' LIMIT 1),
    'bus-21g-ticket-receipt.jpg',
    'image/jpeg',
    245120,
    'Photo of manual fare ticket issued instead of zero-fare pink ticket.'
  ),
  (
    2,
    (SELECT `id` FROM `complaints` WHERE `tracking_code` = 'WBR-2026-0003' LIMIT 1),
    'route-47a-seat-signage.png',
    'image/png',
    182400,
    'Front-row reserved women seating board reference.'
  );

INSERT IGNORE INTO `complaint_updates` (`id`, `complaint_id`, `actor_user_id`, `previous_status`, `new_status`, `remarks`, `created_at`)
VALUES
  (
    1,
    (SELECT `id` FROM `complaints` WHERE `tracking_code` = 'WBR-2026-0001' LIMIT 1),
    (SELECT `id` FROM `users` WHERE `email` = 'citizen@womenbusrights.org' LIMIT 1),
    NULL,
    'submitted',
    'Complaint registered by passenger and assigned tracking reference WBR-2026-0001.',
    '2026-12-01 08:50:00'
  ),
  (
    2,
    (SELECT `id` FROM `complaints` WHERE `tracking_code` = 'WBR-2026-0001' LIMIT 1),
    (SELECT `id` FROM `users` WHERE `email` = 'officer@womenbusrights.org' LIMIT 1),
    'submitted',
    'under_review',
    'Routed to Tambaram Depot verification desk for duty roster lookup.',
    '2026-12-01 11:15:00'
  ),
  (
    3,
    (SELECT `id` FROM `complaints` WHERE `tracking_code` = 'WBR-2026-0001' LIMIT 1),
    (SELECT `id` FROM `users` WHERE `email` = 'officer@womenbusrights.org' LIMIT 1),
    'under_review',
    'investigation',
    'Trip log and ETM zero-ticket roll requested from Tambaram Depot supervisor.',
    '2026-12-02 09:30:00'
  ),
  (
    4,
    (SELECT `id` FROM `complaints` WHERE `tracking_code` = 'WBR-2026-0003' LIMIT 1),
    (SELECT `id` FROM `users` WHERE `email` = 'citizen@womenbusrights.org' LIMIT 1),
    NULL,
    'submitted',
    'Complaint registered for Route 47A reserved seat violation.',
    '2026-11-30 17:15:00'
  ),
  (
    5,
    (SELECT `id` FROM `complaints` WHERE `tracking_code` = 'WBR-2026-0003' LIMIT 1),
    (SELECT `id` FROM `users` WHERE `email` = 'officer@womenbusrights.org' LIMIT 1),
    'submitted',
    'resolved',
    'Avadi Depot supervisor counseled onboard crew; compliance inspection logged.',
    '2026-12-01 14:10:00'
  );

INSERT IGNORE INTO `complaint_id_counters` (`seq_year`, `last_seq`) VALUES (2026, 100000);

INSERT IGNORE INTO `admin_settings` (`setting_key`, `setting_value`)
VALUES
  ('sla_overdue_days', '7'),
  ('max_evidence_files', '5'),
  ('require_rejection_reason', '1'),
  ('allow_anonymous_complaints', '1');
