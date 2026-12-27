#!/usr/bin/env bash
# Run from repository root with Docker, Node 22+, npm and psql.
set -euo pipefail
tmp=$(mktemp -d /tmp/portfolio-XXXXXXXX)
cp -R supabase/migrations "$tmp/migrations"
cp supabase/tests/{reads.mjs,portfolio_read_access.sql} "$tmp/"
mkdir -p "$tmp/media" "$tmp/functions/media-upload"
cp supabase/functions/media-upload/*.mjs "$tmp/functions/media-upload/"
cp supabase/media/handler.mjs "$tmp/media/"
cp supabase/media/{package.json,package-lock.json} "$tmp/"
cd "$tmp"
npm ci --ignore-scripts --no-audit --no-fund
cli() { npx --yes supabase@2.75.0 "$@"; }
cli init --yes
sed -i.bak '/^\[auth.mfa.totp\]/,/^$/s/_enabled = false/_enabled = true/' supabase/config.toml
mkdir -p supabase/migrations
cp migrations/*.sql supabase/migrations/
# Use a unique local project. Never stop or reuse a developer's stack.
trap 'cli stop --no-backup' EXIT
export SUPABASE_INTERNAL_IMAGE_REGISTRY="${SUPABASE_INTERNAL_IMAGE_REGISTRY:-docker.io}"
cli start -x realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor >/dev/null
cli status -o json | node reads.mjs
