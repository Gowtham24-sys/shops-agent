#!/bin/sh
# Runs the security tests on a throwaway local Postgres.
set -e
B=/usr/lib/postgresql/16/bin; D=$(mktemp -d); cd "$(dirname "$0")/.."
chmod 755 "$D"; ROOT=$(pwd)
RUN=""; [ "$(id -u)" = 0 ] && { chown postgres "$D"; RUN="runuser -u postgres --"; }
$RUN $B/initdb -D $D/db -A trust >/dev/null
$RUN $B/pg_ctl -D $D/db -o "-k $D -c listen_addresses=''" -l $D/log -w start >/dev/null
trap '$RUN $B/pg_ctl -D $D/db -w stop >/dev/null' EXIT
cat tests/stub_supabase.sql supabase/migrations/001_init.sql tests/rls_test.sql | psql -h $D -U postgres -d postgres -v ON_ERROR_STOP=1 -q -o /dev/null 2>&1 | sed 's/^psql:[^ ]* //'
