#!/usr/bin/env bash
set -euo pipefail

# Isolated local PostgreSQL only. Does not connect to any project/live database.
for binary in initdb pg_ctl psql; do
  command -v "$binary" >/dev/null || { echo "Missing $binary; install PostgreSQL to run this test."; exit 1; }
done
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
temp="$(mktemp -d /tmp/runsecrets-schema-test.XXXXXX)"
port=55439
cleanup() {
  pg_ctl -D "$temp/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$temp"
}
trap cleanup EXIT
initdb -D "$temp/data" -U runsecrets_test --auth=trust --no-locale >"$temp/init.log" 2>&1
pg_ctl -D "$temp/data" -l "$temp/postgres.log" -o "-F -k '$temp' -c listen_addresses='' -p $port" -w start >/dev/null
psql_args=(-X -v ON_ERROR_STOP=1 -h "$temp" -p "$port" -U runsecrets_test -d postgres)
psql "${psql_args[@]}" -f "$root/supabase/tests/bootstrap.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202611300001_runsecrets_core.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202611300003_comment_threads.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/tests/access-control.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/comment-threads.sql"
echo "Passed isolated schema and ownership tests. Supabase Auth/Storage API integration still requires a live project."
