#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Script: backend/scripts/sync_superadmin_role.sh
# Purpose: Grant 'admin' role to Super Admin Mood810 for restriction access
# ==============================================================================

DATABASE_URL="${DATABASE_URL:-postgres://serveradmin:change-this-password@localhost:5432/serveradmin?sslmode=disable}"

echo "==> [backend/scripts/sync_superadmin_role] Executing role synchronization..."

if command -v psql >/dev/null 2>&1; then
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<-EOSQL
        UPDATE users
        SET role = 'admin', updated_at = now()
        WHERE (LOWER(username) = 'mood810' OR role = 'super_admin')
          AND role != 'admin';

        SELECT id, username, email, role, updated_at
        FROM users
        WHERE LOWER(username) = 'mood810' OR role = 'super_admin';
EOSQL
    echo "==> [backend/scripts/sync_superadmin_role] Done."
else
    echo "==> psql not found. Handled by Go startup hook in cmd/api/main.go."
fi
