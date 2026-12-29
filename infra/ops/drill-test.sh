#!/usr/bin/env bash
# Only in the disposable lab container, with a fresh tmpfs.
set -euo pipefail
[[ ${DRILL_LAB:-} == fresh && $(id -un) == postgres ]]
umask 077
cd /ops
work=$(mktemp -d)
export PGHOST="$work" PGDATABASE=postgres RESTORE_FIXTURE=isolated RECOVERY_SOCKET="$work"
export BACKUP_DIR="$work" AGE_IDENTITY="$work/id" AGE_RECIPIENTS="$work/recipients"
initdb -D "$work/pg" --auth-local=trust --auth-host=reject --encoding=UTF8 --no-locale >/dev/null
pg_ctl -D "$work/pg" -o "-k $work -c listen_addresses=''" -l "$work/log" -w start >/dev/null
trap 'pg_ctl -D "$work/pg" -w stop >/dev/null' EXIT
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE restore_operator LOGIN CREATEDB NOSUPERUSER;
CREATE TABLE "_prisma_migrations" (finished_at timestamp, rolled_back_at timestamp);
CREATE TABLE "User" (id int PRIMARY KEY, name text NOT NULL);
INSERT INTO "User" VALUES (1,'İzmir ı I i');
CREATE TABLE "Course" (id int PRIMARY KEY);
CREATE TABLE "Assignment" (course_id int REFERENCES "Course");
SQL
age-keygen -o "$AGE_IDENTITY" 2>/dev/null
age-keygen -y "$AGE_IDENTITY" > "$AGE_RECIPIENTS"
name=$(TEXTFILE_DIR="$work" bash backup.sh)
grep -Eq '^oy_backup_timestamp_seconds [0-9]+$' "$work/oy-backup.prom"
db=$(bash restore-drill.sh "$work/$name")
[[ $(psql -XAtq -d "$db" -c 'SELECT name FROM "User" WHERE id=1') == 'İzmir ı I i' ]]
head -c 120 "$work/$name" > "$work/broken"
if bash restore-drill.sh "$work/broken" >/dev/null 2>&1; then exit 1; fi
if RESTORE_FIXTURE=production bash restore-drill.sh "$work/$name" >/dev/null 2>&1; then exit 1; fi
echo 'PASS encrypted backup, isolated restore, UTF8 row, damaged archive and non-lab rejection'
