#!/usr/bin/env bash
set -euo pipefail

: "${BACKUP_FILE:?Set BACKUP_FILE to the downloaded .dump.gpg file.}"
: "${BACKUP_ENCRYPTION_KEY:?Set BACKUP_ENCRYPTION_KEY to the backup passphrase.}"
: "${RESTORE_DB_URL:?Set RESTORE_DB_URL to an EMPTY PostgreSQL database connection string.}"

command -v docker >/dev/null
command -v gpg >/dev/null
test -s "$BACKUP_FILE"

umask 077
workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

echo "Decrypting and validating the archive."
printf '%s' "$BACKUP_ENCRYPTION_KEY" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 \
  --decrypt --output "$workdir/mat-public.dump" "$BACKUP_FILE"
docker run --rm --volume "$workdir:/backup" postgres:17-alpine \
  pg_restore --list /backup/mat-public.dump >/dev/null

echo "Restoring public schema into the supplied empty target database."
echo "No DROP, --clean, or database deletion command is used."
docker run --rm --env RESTORE_DB_URL --volume "$workdir:/backup" postgres:17-alpine sh -ec \
  'pg_restore --dbname="$RESTORE_DB_URL" --no-owner --no-acl --exit-on-error --single-transaction /backup/mat-public.dump'

echo "Restore command completed. Run the MAT reconciliation and application smoke tests before any cutover."
