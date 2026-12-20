#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL to the database connection string.}"
: "${BACKUP_ENCRYPTION_KEY:?Set BACKUP_ENCRYPTION_KEY to a strong random passphrase.}"
: "${CLOUDFLARE_ACCOUNT_ID:?Set CLOUDFLARE_ACCOUNT_ID.}"
: "${R2_BUCKET:?Set R2_BUCKET to the private backup bucket name.}"
: "${AWS_ACCESS_KEY_ID:?Set AWS_ACCESS_KEY_ID to an R2 S3 token key.}"
: "${AWS_SECRET_ACCESS_KEY:?Set AWS_SECRET_ACCESS_KEY to an R2 S3 token secret.}"

command -v docker >/dev/null
command -v gpg >/dev/null
command -v aws >/dev/null

umask 077
workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
archive="$workdir/mat-public.dump"
encrypted="$workdir/mat-public-${stamp}.dump.gpg"
endpoint="https://${CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com"
key="mat-postgres/${stamp}/mat-public.dump.gpg"

echo "Creating a consistent PostgreSQL custom-format export of the public schema."
docker run --rm --env SUPABASE_DB_URL --volume "$workdir:/backup" postgres:17-alpine sh -ec \
  'pg_dump "$SUPABASE_DB_URL" --format=custom --schema=public --no-owner --no-acl --file=/backup/mat-public.dump'

test -s "$archive"
echo "Encrypting the database export before it leaves the runner."
printf '%s' "$BACKUP_ENCRYPTION_KEY" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 \
  --symmetric --cipher-algo AES256 --output "$encrypted" "$archive"

echo "Verifying encryption integrity and PostgreSQL archive readability."
printf '%s' "$BACKUP_ENCRYPTION_KEY" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 \
  --decrypt --output "$workdir/verify.dump" "$encrypted"
docker run --rm --volume "$workdir:/backup" postgres:17-alpine \
  pg_restore --list /backup/verify.dump >/dev/null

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
  "object": "$key"
}
EOF

export AWS_DEFAULT_REGION=auto
export AWS_EC2_METADATA_DISABLED=true
echo "Uploading encrypted backup to Cloudflare R2."
aws s3 cp "$encrypted" "s3://${R2_BUCKET}/$key" --endpoint-url "$endpoint" \
  --only-show-errors --metadata "sha256=$sha"
aws s3 cp "$workdir/backup.sha256" "s3://${R2_BUCKET}/mat-postgres/${stamp}/backup.sha256" \
  --endpoint-url "$endpoint" --only-show-errors
aws s3 cp "$workdir/manifest.json" "s3://${R2_BUCKET}/mat-postgres/${stamp}/manifest.json" \
  --endpoint-url "$endpoint" --only-show-errors

remote_sha="$(aws s3api head-object --bucket "$R2_BUCKET" --key "$key" --endpoint-url "$endpoint" --query 'Metadata.sha256' --output text)"
if [[ "$remote_sha" != "$sha" ]]; then
  echo "::error::R2 backup checksum metadata does not match the uploaded archive."
  exit 1
fi

echo "Backup uploaded and checksum metadata verified: $key"
