#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Script: sync_superadmin_role.sh
# Purpose: Find super admin Mood810 and assign the 'admin' role so he can access
#          all RBAC restrictions (operations, terminal, SSH management) while
#          retaining his Superadmin status across the system.
# Runs automatically when the server starts, and can also be run standalone.
# ==============================================================================

DATABASE_URL="${DATABASE_URL:-postgres://serveradmin:change-this-password@localhost:5432/serveradmin?sslmode=disable}"

echo "==> [sync_superadmin_role] Locating Super Admin Mood810..."

if command -v psql >/dev/null 2>&1; then
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<-EOSQL
        -- Grant admin role to Mood810 so he satisfies RBAC checks:
        -- Valid roles are: 'admin', 'operator', 'viewer'
        UPDATE users
        SET role = 'admin', updated_at = now()
        WHERE (LOWER(username) = 'mood810' OR role = 'super_admin')
          AND role != 'admin';

        -- Verify updated record:
        SELECT id, username, email, role, must_change_password, updated_at
        FROM users
        WHERE LOWER(username) = 'mood810' OR role = 'super_admin';
EOSQL
    echo "==> [sync_superadmin_role] Success: Super Admin Mood810 now has the 'admin' role with full access to restrictions."
else
    echo "==> [sync_superadmin_role] Note: psql command not found in PATH."
    echo "==> The server Go startup hook (api.store.SyncSuperAdminRole) automatically executes this on server startup."
fi
