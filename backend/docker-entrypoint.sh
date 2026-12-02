#!/bin/sh
set -eu

DB_HOST="${DB_HOST:-postgres}"
DB_PORT="${DB_PORT:-5432}"
DB_WAIT_TIMEOUT="${DB_WAIT_TIMEOUT:-60}"

echo "[Backend] Esperando a PostgreSQL en ${DB_HOST}:${DB_PORT}..."
elapsed=0
until pg_isready -h "$DB_HOST" -p "$DB_PORT" -U "${DB_USER:-document_runtime}" >/dev/null 2>&1; do
  elapsed=$((elapsed + 2))
  if [ "$elapsed" -ge "$DB_WAIT_TIMEOUT" ]; then
    echo "[Backend] Error: PostgreSQL no respondió en ${DB_WAIT_TIMEOUT}s." >&2
    exit 1
  fi
  sleep 2
done
echo "[Backend] PostgreSQL disponible."

# Ensure mounted volumes have temp directory ready
mkdir -p "${STORAGE_DIR:-/app/storage}" "${STORAGE_TEMP_DIR:-/app/storage/tmp}" "${BACKUPS_DIR:-/app/backups}"

# Apply pending idempotent SQL migrations and runtime role grants via migrator role
echo "[Backend] Verificando migraciones SQL y permisos de ejecución..."
node --input-type=module -e "import { initDatabase, closeDatabase } from './src/db/database.js'; await initDatabase(); await closeDatabase();"

# Seed initial users & sample workspace only when database has zero users
if [ "${AUTO_SEED_ON_EMPTY:-true}" = "true" ]; then
  if [ -n "${SEED_PASSWORD:-}" ]; then
    echo "[Backend] Verificando usuarios iniciales (solo si la base está vacía)..."
    node src/db/seed.js
  else
    echo "[Backend] Aviso: SEED_PASSWORD no está definido; omitiendo creación automática de usuarios iniciales."
  fi
fi

echo "[Backend] Iniciando servidor API REST..."
exec "$@"
