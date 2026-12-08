#!/usr/bin/env bash
set -euo pipefail
umask 077
if [[ "${ISOLATED_RECEIPT_STAGING:-}" != 'true' ]]; then
  echo 'Refusing to start a staging build without its explicit isolated staging flag' >&2
  exit 1
fi
if [[ -n "${DATABASE_URL:-}" ]]; then
  echo 'Externally supplied database URL is forbidden in this staging image' >&2
  exit 1
fi
: "${OWNER_EMAIL:?}" "${OWNER_PASSWORD:?}" "${FRONTEND_ORIGIN:?}" "${JWT_SECRET:?}" "${INTERNAL_PAYMENT_CREDIT_KEY:?}" "${STAGING_DATABASE_PASSWORD:?}"
[[ "$FRONTEND_ORIGIN" =~ ^https://[a-z0-9-]+[.]msk1[.]amvera[.]tech$ || "$FRONTEND_ORIGIN" = 'http://127.0.0.1:3000' ]]
[[ "$FRONTEND_ORIGIN" != 'https://professional-volokovykh.msk1.amvera.tech' ]]
[[ "$OWNER_EMAIL" =~ ^[a-zA-Z0-9._+-]+@staging[.]invalid$ && ${#OWNER_PASSWORD} -ge 16 ]]
[[ "$STAGING_DATABASE_PASSWORD" =~ ^[a-fA-F0-9]{32,128}$ && ${#JWT_SECRET} -ge 32 && ${#INTERNAL_PAYMENT_CREDIT_KEY} -ge 32 ]]
export PGDATA=/data/receipt-staging-pg
export DATABASE_URL="postgresql://postgres:$STAGING_DATABASE_PASSWORD@127.0.0.1:5432/receipt_staging?schema=public"
export INTERNAL_PAYMENT_CREDIT_TIME_ZONE=Europe/Moscow
export INTERNAL_PAYMENT_CREDIT_ORIGIN=http://127.0.0.1:3101
export PUBLIC_API_URL="$FRONTEND_ORIGIN/api" ACCOUNT_APP_URL="$FRONTEND_ORIGIN"
export NODE_ENV=production OWNER_TENANT_NAME='Professional Staging'

install -d -m 700 -o postgres -g postgres "$PGDATA"
install -d -m 755 -o postgres -g postgres /var/run/postgresql
if [[ ! -s "$PGDATA/PG_VERSION" ]]; then
  pwfile=$(mktemp)
  trap 'rm -f "$pwfile"' EXIT
  printf '%s\n' "$STAGING_DATABASE_PASSWORD" >"$pwfile"
  chown postgres:postgres "$pwfile"
  runuser -u postgres -- initdb -D "$PGDATA" --auth-local=peer --auth-host=scram-sha-256 --pwfile="$pwfile"
  rm -f "$pwfile"
  trap - EXIT
fi
runuser -u postgres -- pg_ctl -D "$PGDATA" -o "-h 127.0.0.1 -p 5432" -l "$PGDATA/start.log" -w start
stop() {
  [[ -z "${CORE_PID:-}" ]] || kill "$CORE_PID" 2>/dev/null || true
  [[ -z "${PROF_PID:-}" ]] || kill "$PROF_PID" 2>/dev/null || true
  [[ -z "${NGINX_PID:-}" ]] || kill "$NGINX_PID" 2>/dev/null || true
  runuser -u postgres -- pg_ctl -D "$PGDATA" -m fast -w stop >/dev/null || true
}
trap stop EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
if ! runuser -u postgres -- psql -tAc "SELECT 1 FROM pg_database WHERE datname = 'receipt_staging'" | grep -qx 1; then
  runuser -u postgres -- createdb receipt_staging
fi

cd /srv/core/server
node node_modules/prisma/build/index.js migrate deploy
node node_modules/ts-node/dist/bin.js prisma/seed-owner.ts
node node_modules/ts-node/dist/bin.js prisma/seed-staging.ts
node scripts/receipt-staging-fixture.cjs
(cd /srv/professional-server && exec node backend/server.mjs) &
PROF_PID=$!
PORT=3101 node dist/main.js &
CORE_PID=$!
nginx -g 'daemon off;' &
NGINX_PID=$!
wait -n "$PROF_PID" "$CORE_PID" "$NGINX_PID"
