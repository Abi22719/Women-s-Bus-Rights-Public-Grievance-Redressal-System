# Security, Privacy & Production-Readiness Checklist

## 1. Security Controls Implemented & Verified in Code/Mocked Tests

| Control | Implementation | Verification Scope |
|---|---|---|
| Password Hashing | `scrypt` via Werkzeug (`backend/app/auth/security.py`) + dummy hash timing guard | Automated unit & API test (`pytest`) |
| Session Auth & Revocation | Signed `URLSafeTimedSerializer` token + `user_sessions` DB revocation ledger + explicit logout & password-reset revocation | Automated API tests (`pytest`) |
| Role-Based Access Control (RBAC) | `require_auth` / `require_roles('citizen'\|'officer'\|'admin')`, public registration locked to `citizen`, frontend `ProtectedRoute` | Automated backend & frontend tests |
| Server-Side Validation | Explicit field/format validation across auth, complaints, admin, officer, evidence, privacy (`errors.ValidationError`) | Automated backend API tests |
| SQL Injection Prevention | Parameterized `%s` PyMySQL queries across all blueprints; tested `' OR '1'='1' --` login & tracking inputs | Automated code scan + security tests |
| XSS & Clickjacking Protection | React JSX escaping (`0` `dangerouslySetInnerHTML`/`eval`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, API & Nginx `Content-Security-Policy` | Automated header & code scan tests |
| CSRF Protection | `SameSite=Strict` (prod) + `wbr_csrf` / `X-CSRF-Token` constant-time check for cookie-authenticated mutations (`app/__init__.py`, `apiClient.js`) | Automated CSRF block/allow test (`pytest`) |
| Rate Limiting | `SlidingWindowRateLimiter` on `/auth/login`, `/auth/forgot-password`, `/auth/register`, and `POST /complaints` returning HTTP `429` + `Retry-After` | Automated rate-limit tests (`pytest`) |
| Secure File Uploads | `MAX_CONTENT_LENGTH` (30 MB cap), extension allowlist, MIME match, binary magic-byte checks, script/executable/EICAR blocking, UUID names outside webroot, `nosniff` + `attachment` downloads | Automated upload security tests (`pytest`) |
| Safe Error Handling | Centralized JSON error handlers suppressing tracebacks when `DEBUG=False`, sanitized `/health` output, 7 bilingual UI error pages + offline recovery banner | Automated backend & frontend tests |
| Environment Security | `.gitignore` blocks `.env`, `create_app("production")` rejects weak/placeholder `SECRET_KEY`/`JWT_SECRET_KEY` | Automated fail-closed test (`pytest`) |
| HTTPS & Secure Cookies | `ProductionConfig` sets `SESSION_COOKIE_SECURE=True`, `SameSite=Strict`, `HSTS_ENABLED=True`, `ProxyFix`, plus Nginx TLS config | Automated config tests + Nginx template |
| Audit Trail & Logging | `admin_audit_logs` records admin/officer/privacy/AI actions + rotating file log handler (`wbr_api.log`) | Automated audit log assertions |
| Backup Procedures | `database/scripts/backup_mysql.sh`, `backup_mysql.ps1`, and `restore_mysql.sh` with SHA-256 verification | Scripts delivered; requires live server run |

---

## 2. Privacy Compliance Measures

- **Data Minimization**: Public and anonymous complaint submissions do not require personal contact identifiers (`PrivacyPolicyPage.jsx`, `ComplaintsPage.jsx`).
- **Transparent Notices**: Six structured bilingual sections (`en.js`, `ta.js`) document minimization, usage, location consent, restricted evidence access, retention windows (`365`-day post-resolution anonymization target, `30`-day revoked session purge), and user rights.
- **Evidence & Location Isolation**: Evidence files are hidden from public tracking pages and gated by ownership/assignment/admin role checks; GPS coordinates require explicit user consent and are omitted from public tracking/analytics APIs (`analytics/routes.py`, `complaints/routes.py`).
- **User Access & Deletion Workflow**: Signed-in passengers can export stored account/complaint JSON (`GET /api/v1/passenger/privacy/export`) and submit verified deletion/anonymization requests (`POST /api/v1/passenger/privacy/deletion-request`) in `PassengerProfilePage.jsx`.

---

## 3. Production-Readiness Pre-Launch Sign-Off Checklist (Staging Required)

Because automated tests ran locally inside a sandbox without network access to MySQL, Nginx, or physical mobile devices, operators **must** complete these staging checks before declaring production go-live:

- [ ] Provision MySQL 8 server, run `database/schema.sql`, and verify `backend/test_db.py` passes against live MySQL.
- [ ] Run concurrency/uniqueness tests and `backup_mysql.sh` + `restore_mysql.sh` dry-run against staging MySQL.
- [ ] Replace placeholder secrets in `backend/.env` and verify `gunicorn wsgi:application` starts cleanly with `FLASK_ENV=production`.
- [ ] Install ClamAV (`clamd` / `clamscan`) if `EVIDENCE_SCANNER_MODE=clamav` is enabled.
- [ ] Configure TLS certificates on Nginx and verify HTTP->HTTPS redirect, HSTS header, `wbr_session` `Secure` cookie flag, and `POST` upload limits via live browser traffic.
- [ ] Perform manual end-to-end UI checks on real Android, iOS Safari, tablet, and desktop browsers in both English and Tamil (`தமிழ்`), plus verify live YouTube embed & OpenStreetMap tiles behind production CSP.
- [ ] Configure scheduled cron execution for `backup_mysql.sh` and retention cleanup of `user_sessions` / `privacy_requests`.

---

## 4. Known Limitations

1. **In-Memory Rate Limiter & WSGI Workers**: `SlidingWindowRateLimiter` (`backend/app/auth/security.py`) stores sliding buckets per process; under multi-worker Gunicorn (`--workers 4`), per-IP limits are enforced independently per worker unless replaced with a shared Redis backend.
2. **MySQL Transaction & Backup Scripts Untested Against Live MySQL Here**: In this local Windows sandbox environment, socket access to `127.0.0.1:3306` failed with `WinError 10013` (permissions/no running MySQL daemon), so backend tests executed against `InMemoryAuthStore` rather than a live MySQL instance.
3. **Browser Geolocation, Microphone & External Embeds**: Live device GPS (`navigator.geolocation`), Web Speech API (`SpeechRecognition`/`speechSynthesis`), OpenStreetMap tile/Nominatim lookups, and YouTube IFrame playback require HTTPS + user permission grants in real browsers and could not be exercised live inside JSDOM.
4. **Notification Channels**: Email (SMTP) and SMS webhook providers remain disabled by default (`EMAIL_PROVIDER=disabled`, `SMS_PROVIDER=disabled`) and require verified gateway credentials before live delivery.
5. **Privacy Retention Automation**: Data export and deletion requests are logged and queued in `privacy_requests` + `admin_audit_logs`; automated scheduled anonymization after 365 days requires an administrative cron job on the host.
