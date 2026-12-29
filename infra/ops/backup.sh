#!/usr/bin/env bash
# PostgreSQL 16. Supply libpq settings and a public recipient file externally.
set -euo pipefail
umask 077
[[ ${BACKUP_DIR:?} = /* && -d $BACKUP_DIR && -s ${AGE_RECIPIENTS:?} ]]
[[ ${PGDATABASE:?} =~ ^[a-zA-Z0-9_]+$ ]]
if [[ ${PGHOST:?} != /* ]]; then
  [[ ${PGSSLMODE:-} == verify-full && -s ${PGSSLROOTCERT:?} && -z ${PGSERVICE:-} ]]
fi
partial=$(mktemp "$BACKUP_DIR/.partial.XXXXXXXX")
trap 'unlink "$partial"' EXIT
pg_dump --no-password --format=custom --lock-wait-timeout=5s 2>/dev/null |
  age -R "$AGE_RECIPIENTS" -o "$partial"
[[ -s $partial ]]
name="$(date -u +%Y%m%dT%H%M%SZ)-${partial##*.}.dump.age"
# Publish only after both commands succeed. Never overwrite a prior backup.
ln "$partial" "$BACKUP_DIR/$name"
if [[ -n ${TEXTFILE_DIR:-} ]]; then
  [[ $TEXTFILE_DIR = /* && -d $TEXTFILE_DIR ]]
  metric=$(mktemp "$TEXTFILE_DIR/.backup.XXXXXXXX")
  printf 'oy_backup_timestamp_seconds %s\n' "$(date +%s)" > "$metric"
  chmod 0644 "$metric"
  mv -f "$metric" "$TEXTFILE_DIR/oy-backup.prom"
fi
printf '%s\n' "$name"
