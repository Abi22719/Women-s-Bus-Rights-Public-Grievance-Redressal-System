# Testing & Verification Report — Women's Bus Rights Portal

Generated after final Module 18 security, error-handling, privacy, and deployment changes.

---

## 1. Executed Test Suites & Results

| Suite | Command | Outcome | Duration | Execution Scope / Environment |
|---|---|---|---|---|
| **Backend API & Security (`pytest`)** | `backend\.venv\Scripts\python.exe -m pytest -c backend\pytest.ini backend\tests -v` | **27 passed (27/27)** | 36.36s | Mocked DB (`InMemoryAuthStore` + `TestingConfig`); `test_app.py` (22) + `test_security_and_deployment.py` (5) |
| **Frontend UI & Flows (`Vitest`)** | `npm --prefix frontend test` | **16 files passed (16/16), 50 tests passed (50/50)** | 42.67s | JSDOM React Testing Library with mocked `fetch`/service stubs |
| **Frontend Production Build (`Vite`)** | `npm --prefix frontend run build` | **Built (exit code 0)** | 11.89s | 1714 modules; `dist/assets/index-DQdW31Q1.css` (87.27 kB), `dist/assets/index-BmMu5RpX.js` (943.08 kB) |
| **Live MySQL Connectivity Check** | `backend\.venv\Scripts\python.exe backend\test_db.py` | **Failed (exit code 1 — `WinError 10013`)** | — | Sandbox socket restrictions prevented live MySQL connection on `127.0.0.1:3306` |

---

## 2. Functional Test Coverage Summary

| Functional Area | Verified Backend Tests (`pytest`) | Verified Frontend Tests (`Vitest`) |
|---|---|---|
| 1. User Registration | `test_passenger_registration_hashes_password_and_sets_cookie`, `test_public_registration_blocks_privileged_roles` | `src/test/auth.test.jsx` |
| 2. Login & Session Security | `test_spoofed_headers_rejected_and_rbac_enforced`, `test_login_rate_limiting_and_logout_revocation`, `test_password_reset_workflow_revokes_old_sessions`, `test_csrf_protection_enforced_for_cookie_mutations` | `src/test/auth.test.jsx` |
| 3. Bilingual Language Switching (EN / தமிழ்) | `test_ai_triage_tamil_and_english` | `src/test/i18n.test.jsx`, `src/test/App.test.jsx`, `src/test/securityErrorResponsive.test.jsx` |
| 4. Complaint Submission & Drafts | `test_complaint_id_generated_post_insert_and_duplicate_prevented`, `test_authenticated_draft_and_multipart_evidence_upload` | `src/test/complaintWizard.test.jsx` |
| 5. Evidence Upload & Malware Defense | `test_evidence_upload_security_scanning_access_control_and_metadata`, `test_evidence_malware_executable_and_double_extension_blocked` | `src/test/evidenceUpload.test.jsx` |
| 6. GPS & Location Selection | `test_location_consent_validation_bus_stops_and_public_privacy` | `src/test/locationSelector.test.jsx` |
| 7. Unique Complaint ID Generation (`WBR-YYYY-XXXXXX`) | `test_module9_unique_id_non_reuse_concurrency_and_rollback` | `src/test/complaintWizard.test.jsx` |
| 8. Complaint Tracking & History | `test_module10_tracking_timeline_privacy_rejection_and_history` | `src/test/trackingPage.test.jsx` |
| 9. Admin Assignment & Portal | `test_module11_admin_portal_management_officer_assignment_audit_and_security` | `src/test/adminDashboard.test.jsx` |
| 10. Officer Investigation Workflow | `test_module12_officer_dashboard_scoping_actions_and_audit` | `src/test/officerDashboard.test.jsx` |
| 11. AI Complaint Classification | `test_module13_ai_classification_pipeline_bilingual_and_human_review` | `src/test/aiClassification.test.jsx` |
| 12. Repeated Complaint Detection | `test_module14_repeated_complaint_detection_thresholds_and_human_review` | `src/test/recurrenceDetection.test.jsx` |
| 13. Route Analytics & Map Visualization | `test_module15_route_analytics_map_filters_drilldown_and_csv_privacy` | `src/test/routeAnalytics.test.jsx` |
| 14. Notifications & Escalations | `test_module16_notifications_channels_dedup_preferences_and_escalations` | `src/test/notificationsCentre.test.jsx` |
| 15. Voice Features & Accessibility | Voice blueprint endpoints mounted & verified in app factory | `src/test/passenger.test.jsx`, `src/test/musicAndAccessibility.test.jsx` |

---

## 3. UI, Error Handling & Privacy Coverage (`Vitest`)

- **7 Dedicated Error Pages in Both English & Tamil (`src/test/securityErrorResponsive.test.jsx`)**:
  - `server-unavailable`, `database-unavailable`, `invalid-input`, `upload-failure`, `unauthorized`, `missing-complaint`, `network-offline` verified across `/unauthorized` and `/error/:kind`, plus live `offline`/`online` window recovery banner in `MainLayout.jsx`.
- **Responsive Viewports Verified in EN & தமிழ் (`src/test/securityErrorResponsive.test.jsx`)**:
  - Android (`360x800`, EN), iPhone (`390x844`, தமிழ்), Tablet (`768x1024`, EN), Laptop (`1280x800`, தமிழ்), Desktop (`1440x900`, EN) rendered without layout errors in JSDOM.
- **Privacy Controls Verified (`test_privacy_export_deletion_request_and_health_readiness` + `securityErrorResponsive.test.jsx`)**:
  - Verified `/privacy` retention & deletion disclosures, `/api/v1/passenger/privacy/export` (no `password_hash` exposed, audit logged), and `/api/v1/passenger/privacy/deletion-request` duplicate prevention & UI submission in `PassengerProfilePage.jsx`.

---

## 4. Items Not Verified in Automated Sandbox Tests (Staging Required)

Because automated tests ran under `InMemoryAuthStore` (backend) and `JSDOM` (frontend) without external socket/browser device access, the following items **have not been tested live yet** and must be verified on the staging host:
1. Live MySQL 8 schema constraints, concurrency locks (`SELECT ... FOR UPDATE`), and `backup_mysql.sh` / `restore_mysql.sh` dry-run.
2. Live Gunicorn + Nginx HTTPS TLS termination, real HSTS/CSP enforcement against external YouTube embeds and OpenStreetMap tiles, and cross-origin cookie behavior.
3. Real physical device layout/touch/speech/GPS verification on Android Chrome, iOS Safari, tablet, and desktop browsers.
4. External SMTP / SMS webhook dispatch and ClamAV (`clamscan`) binary integration.
