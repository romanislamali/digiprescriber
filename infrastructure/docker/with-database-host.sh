#!/bin/sh
# The .env files address PostgreSQL through the port published on the host. Inside Compose the
# address differs, so replace only host and port, then run the given command.
set -eu
: "${DATABASE_HOST:?}"
for name in DATABASE_APP_URL DATABASE_AUTH_URL DATABASE_ADMIN_URL DATABASE_MIGRATION_URL; do
  value=$(printenv "$name" || true)
  if [ -n "$value" ]; then
    export "$name=$(printf '%s' "$value" | sed -E "s#@[^@/]+/#@${DATABASE_HOST}/#")"
  fi
done
exec "$@"
