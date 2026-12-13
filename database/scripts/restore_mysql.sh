#!/usr/bin/env bash
set -euo pipefail

# Verified MySQL restore script
# Usage: ./restore_mysql.sh /var/backups/women-bus-rights/mysql/women_bus_rights_20261204T000000Z.sql.gz

if [ $# -lt 1 ]; then
  echo "Usage: $0 <backup.sql.gz>"
  exit 1
fi

BACKUP_FILE="$1"
SHA_FILE="${BACKUP_FILE}.sha256"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_NAME="${DB_NAME:-women_bus_rights}"
DB_USER="${DB_USER:-root}"

if [ -f "${SHA_FILE}" ]; then
  sha256sum --check "${SHA_FILE}"
fi

if [ -n "${DB_PASSWORD:-}" ]; then
  export MYSQL_PWD="${DB_PASSWORD}"
fi

gunzip -c "${BACKUP_FILE}" | mysql \
  --host="${DB_HOST}" \
  --port="${DB_PORT}" \
  --user="${DB_USER}" \
  --default-character-set=utf8mb4 \
  "${DB_NAME}"

unset MYSQL_PWD || true
echo "Database '${DB_NAME}' restored from ${BACKUP_FILE}"
