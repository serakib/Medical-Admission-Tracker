#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_DB_URL:?Set the Supabase PostgreSQL connection string as a GitHub Actions secret.}"
: "${BACKUP_ENCRYPTION_KEY:?Set MAT_BACKUP_ENCRYPTION_KEY as a GitHub Actions secret.}"

# Fail fast on the common Session Pooler username mistake without printing the secret URL.
node --input-type=module -e '
  const url = new URL(process.env.SUPABASE_DB_URL);
  const username = decodeURIComponent(url.username);
  if (url.hostname.endsWith(".pooler.supabase.com") && username === "postgres") {
    console.error("Invalid Supabase Session Pooler username: use postgres.<project-ref> from the Connect dialog. The password and URL were not printed.");
    process.exit(2);
  }
'

command -v docker >/dev/null
command -v gpg >/dev/null
command -v sha256sum >/dev/null
command -v openssl >/dev/null

umask 077
workdir="$(mktemp -d)"
container="mat-backup-restore-drill-$RANDOM"
restore_password="$(openssl rand -hex 24)"
cleanup() {
  docker rm -f "$container" >/dev/null 2>&1 || true
  rm -rf "$workdir"
}
trap cleanup EXIT

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
archive="$workdir/mat-public.dump"
encrypted="$workdir/mat-public-${stamp}.dump.gpg"

echo "Creating a PostgreSQL custom-format export of the MAT public schema."
docker run --rm --env SUPABASE_DB_URL --volume "$workdir:/backup" postgres:17-alpine sh -ec \
  'pg_dump "$SUPABASE_DB_URL" --format=custom --schema=public --no-owner --no-acl --file=/backup/mat-public.dump'
test -s "$archive"

echo "Encrypting the export before artifact upload."
printf '%s' "$BACKUP_ENCRYPTION_KEY" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 \
  --symmetric --cipher-algo AES256 --output "$encrypted" "$archive"
test -s "$encrypted"

encrypted_bytes="$(wc -c < "$encrypted" | tr -d ' ')"
if (( encrypted_bytes > 25000000 )); then
  echo "::error::Encrypted backup is larger than the 25 MB free-storage safety cap. No artifact was uploaded."
  exit 1
fi

echo "Verifying the encrypted archive can be decrypted and inspected."
printf '%s' "$BACKUP_ENCRYPTION_KEY" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 \
  --decrypt --output "$workdir/verify.dump" "$encrypted"
docker run --rm --volume "$workdir:/backup" postgres:17-alpine \
  pg_restore --list /backup/verify.dump >/dev/null

echo "Running a non-production restore drill in a temporary local PostgreSQL 17 container."
docker run --detach --name "$container" -e POSTGRES_PASSWORD="$restore_password" \
  -p 127.0.0.1:54329:5432 postgres:17-alpine >/dev/null
ready=0
for attempt in $(seq 1 30); do
  if docker exec "$container" pg_isready -U postgres >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
if (( ready != 1 )); then
  echo "::error::Temporary restore database did not become ready."
  exit 1
fi

docker exec "$container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -c 'CREATE SCHEMA IF NOT EXISTS extensions; CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions; CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;' >/dev/null
docker cp "$workdir/verify.dump" "$container:/tmp/mat-public.dump" >/dev/null
docker exec "$container" pg_restore --dbname=postgresql://postgres:"$restore_password"@127.0.0.1:5432/postgres \
  --no-owner --no-acl --exit-on-error --single-transaction /tmp/mat-public.dump

table_count="$(docker exec "$container" psql -U postgres -d postgres -At -v ON_ERROR_STOP=1 \
  -c "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE' and table_name like 'mat_%'")"
if [[ ! "$table_count" =~ ^[0-9]+$ ]] || (( table_count < 20 )); then
  echo "::error::Restore drill found only $table_count MAT tables; expected at least 20."
  exit 1
fi
docker exec "$container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -c "select count(*) from public.mat_students; select count(*) from public.mat_exam_attempts;" >/dev/null

sha="$(sha256sum "$encrypted" | awk '{print $1}')"
printf '%s  %s\n' "$sha" "$(basename "$encrypted")" > "$workdir/backup.sha256"
cat > "$workdir/manifest.json" <<EOF
{
  "createdAt": "$stamp",
  "format": "postgres-custom",
  "scope": "public-schema",
  "encrypted": true,
  "cipher": "OpenPGP AES256",
  "sha256": "$sha",
  "restoreDrill": "passed",
  "restoredMatTables": $table_count
}
EOF

mkdir -p "${RUNNER_TEMP:-/tmp}/mat-backup-artifact"
cp "$encrypted" "$workdir/backup.sha256" "$workdir/manifest.json" "${RUNNER_TEMP:-/tmp}/mat-backup-artifact/"

echo "Encrypted backup ready. SHA-256: $sha"
echo "Temporary restore drill passed with $table_count MAT tables."
