#!/usr/bin/env bash
set -euo pipefail

# Nightly MySQL backup script for Women's Bus Rights Portal
# Usage: DB_USER=wbr_backup DB_PASSWORD=... ./backup_mysql.sh

DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_NAME="${DB_NAME:-women_bus_rights}"
DB_USER="${DB_USER:-root}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/women-bus-rights/mysql}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.sql.gz"
SHA_FILE="${OUT_FILE}.sha256"

mkdir -p "${BACKUP_DIR}"

if [ -n "${DB_PASSWORD:-}" ]; then
  export MYSQL_PWD="${DB_PASSWORD}"
fi

mysqldump \
  --host="${DB_HOST}" \
  --port="${DB_PORT}" \
  --user="${DB_USER}" \
  --single-transaction \
  --routines \
  --triggers \
  --hex-blob \
  --default-character-set=utf8mb4 \
  "${DB_NAME}" | gzip -9 > "${OUT_FILE}"

unset MYSQL_PWD || true

sha256sum "${OUT_FILE}" > "${SHA_FILE}"
chmod 600 "${OUT_FILE}" "${SHA_FILE}"

find "${BACKUP_DIR}" -type f \( -name "${DB_NAME}_*.sql.gz" -o -name "${DB_NAME}_*.sql.gz.sha256" \) -mtime +"${RETENTION_DAYS}" -delete

echo "Backup written: ${OUT_FILE}"
