#!/usr/bin/env bash
# Run as an unprivileged OS user in an isolated recovery host only.
set -euo pipefail
umask 077
[[ ${RESTORE_FIXTURE:-} == isolated && -s ${1:?} && -s ${AGE_IDENTITY:?} ]]
[[ ${RECOVERY_SOCKET:?} = /* && -S $RECOVERY_SOCKET/.s.PGSQL.5432 ]]
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSWORD PGDATABASE
export PGHOST="$RECOVERY_SOCKET" PGPORT=5432 PGUSER=restore_operator
db="drill_$(date -u +%Y%m%d%H%M%S)_$RANDOM"
createdb --no-password --template=template0 "$db"
# A corrupt stream must never yield a successful drill. No --clean or --create.
age -d -i "$AGE_IDENTITY" "$1" |
  pg_restore --no-password --exit-on-error --single-transaction --no-owner --no-privileges -d "$db" 2>/dev/null
export PGDATABASE="$db"
check=$(psql -XAtqw -v ON_ERROR_STOP=1 2>/dev/null <<'SQL'
BEGIN READ ONLY;
SELECT NOT EXISTS (SELECT FROM pg_index WHERE NOT indisvalid OR NOT indisready)
 AND NOT EXISTS (SELECT FROM pg_constraint WHERE NOT convalidated)
 AND NOT EXISTS (SELECT FROM public."_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL)
 AND to_regclass('public."User"') IS NOT NULL
 AND to_regclass('public."Course"') IS NOT NULL
 AND to_regclass('public."Assignment"') IS NOT NULL;
COMMIT;
SQL
)
[[ $check == t ]]
printf '%s\n' "$db"
