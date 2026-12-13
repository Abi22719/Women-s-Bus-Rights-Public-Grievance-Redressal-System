# Deployment Guide — Women's Bus Rights Portal

This guide covers deploying the React (Vite) frontend, Flask API backend, and MySQL 8 production database with HTTPS, environment configuration, backups, and health monitoring.

---

## 1. Architecture Overview

- **Frontend (`frontend/`)**: Built with Vite into static assets (`frontend/dist/`), served over HTTPS by Nginx (`deploy/nginx/women-bus-rights.conf`).
- **Backend (`backend/`)**: Flask application (`backend/wsgi.py`) served behind Nginx via Gunicorn (`deploy/systemd/women-bus-rights-api.service`) or Docker (`deploy/Dockerfile.backend`).
- **Database (`database/`)**: MySQL 8 (`utf8mb4` / `utf8mb4_unicode_ci`) initialized with [schema.sql](../database/schema.sql) and optional reference data [seed.sql](../database/seed.sql).
- **Private Evidence Storage**: Stored outside the web root at `UPLOAD_FOLDER` (recommended `/var/lib/women-bus-rights/evidence`) and streamed only after session + role/ownership authorization via `/api/v1/evidence/file/<id>`.

---

## 2. Environment Variables

Never commit real `.env` files to version control (`.gitignore` excludes `.env`, `backend/.env`, `frontend/.env`).

1. **Backend configuration**: Copy [backend/.env.production.example](../backend/.env.production.example) to `backend/.env` and set:
   - `FLASK_ENV=production` and `FLASK_DEBUG=0`
   - Unique random secrets (`>= 24` characters, 32+ hex recommended) for `SECRET_KEY` and `JWT_SECRET_KEY` (`app/__init__.py` fails closed on startup if placeholder keys are detected)
   - Least-privilege MySQL credentials (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`)
   - Exact HTTPS origin in `CORS_ORIGINS` (e.g., `https://womenbusrights.example.org`)
   - `TRUST_PROXY_COUNT=1` when behind Nginx (`ProxyFix`)
   - `UPLOAD_FOLDER` outside any public static directory, with `EVIDENCE_SCANNER_MODE=clamav` when ClamAV (`clamscan`) is installed
   - `LOG_DIR=/var/log/women-bus-rights` for rotating application logs (`wbr_api.log`)
2. **Frontend build configuration**: Copy [frontend/.env.production.example](../frontend/.env.production.example) to `frontend/.env` (`VITE_API_BASE_URL=/api/v1`).

---

## 3. MySQL Database Initialization

```bash
mysql -u root -p < database/schema.sql
# Optional reference routes, stops, and baseline portal rules:
mysql -u root -p women_bus_rights < database/seed.sql
```

Create a least-privilege application user rather than using `root` in production:

```sql
CREATE USER 'wbr_app_user'@'127.0.0.1' IDENTIFIED BY 'STRONG_PASSWORD_HERE';
GRANT SELECT, INSERT, UPDATE, DELETE ON women_bus_rights.* TO 'wbr_app_user'@'127.0.0.1';
FLUSH PRIVILEGES;
```

Verify connectivity with:

```bash
cd backend
.venv/bin/python test_db.py
```

---

## 4. Build & Deploy (Nginx + Gunicorn / Systemd)

### Step A: Build Frontend Static Assets
```bash
cd frontend
npm ci
npm run build
sudo mkdir -p /var/www/women-bus-rights
sudo cp -r dist /var/www/women-bus-rights/
```

### Step B: Configure Flask API & Gunicorn Service
```bash
cd /opt/women-bus-rights/backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt gunicorn
sudo mkdir -p /var/lib/women-bus-rights/evidence /var/log/women-bus-rights
sudo chown -R www-data:www-data /var/lib/women-bus-rights /var/log/women-bus-rights
sudo cp deploy/systemd/women-bus-rights-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now women-bus-rights-api
```

### Step C: Enable HTTPS & Domain Routing in Nginx
```bash
sudo cp deploy/nginx/women-bus-rights.conf /etc/nginx/sites-available/women-bus-rights.conf
sudo ln -sf /etc/nginx/sites-available/women-bus-rights.conf /etc/nginx/sites-enabled/
# Provision TLS certificates (example using certbot):
sudo certbot --nginx -d womenbusrights.example.org
sudo nginx -t && sudo systemctl reload nginx
```

### Option B: Docker Compose Deployment
Review [docker-compose.prod.yml](../deploy/docker-compose.prod.yml), [Dockerfile.backend](../deploy/Dockerfile.backend), and [Dockerfile.frontend](../deploy/Dockerfile.frontend), mount TLS certs in Nginx, and start with:
```bash
docker compose -f deploy/docker-compose.prod.yml up -d --build
```

---

## 5. Health Check & Application Logs

- **Liveness / Diagnostics**: `GET /api/v1/health` (redacts internal DB host/port and driver errors when `DEBUG=False` and `TESTING=False`).
- **Strict Readiness Probe**: `GET /api/v1/health/ready` returns HTTP `200` only when MySQL responds to `SELECT VERSION()`; returns HTTP `503` otherwise.
- **Application Logs**: Rotating log files (`5 MB`, `5` backups) are written to `LOG_DIR/wbr_api.log` alongside Gunicorn access/error logs in `/var/log/women-bus-rights/`.

---

## 6. Backup & Recovery

- **Linux Automated Backup**: [backup_mysql.sh](../database/scripts/backup_mysql.sh) runs `mysqldump --single-transaction --routines --triggers --hex-blob`, compresses with `gzip -9`, generates a `.sha256` checksum, restricts file permissions (`chmod 600`), and prunes backups older than `RETENTION_DAYS` (`14` by default). Schedule via cron (`0 2 * * *`).
- **Windows Ops Backup**: [backup_mysql.ps1](../database/scripts/backup_mysql.ps1) writes UTF-8 dumps + `.sha256` files and prunes old snapshots.
- **Restore**: Run [restore_mysql.sh](../database/scripts/restore_mysql.sh) against a verified `.sql.gz` archive (validates `.sha256` checksum before restoring).
- **Evidence Backups**: Back up `UPLOAD_FOLDER` (`/var/lib/women-bus-rights/evidence`) in sync with MySQL backups to preserve attachment referential integrity.
