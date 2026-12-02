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
psql "${psql_args[@]}" -c "insert into auth.users(id, raw_user_meta_data) values ('33333333-3333-4333-8333-333333333333', '{}');" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010001_short_student_handles.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010002_account_privacy_preferences.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010003_private_follow_visibility.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010004_moderation_admin_security.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010005_moderator_deactivation.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010006_student_blocks_and_mutes.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010007_block_changes_via_rpc.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010008_secure_student_polls.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010009_edit_own_comments.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010010_secure_quote_reposts.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010011_secure_anonymous_direct_messages.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010012_secure_student_stories.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010013_story_submission_safeguards.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010014_community_feeds_and_creation.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010015_private_community_access.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010016_private_message_replies_reactions.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010017_private_message_reporting.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010018_story_report_types.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010019_student_verification_review.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010020_change_student_handle.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010021_account_restriction_appeals.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/202612010022_video_post_media.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/20261202142150_private_message_media.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/20261202145137_private_message_presence.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/20261202150227_private_message_realtime_authorization.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/20261202150637_private_presence_partner_privacy.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/migrations/20261202152000_post_audience_controls.sql" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/tests/short-handles.sql"
psql "${psql_args[@]}" -c "delete from auth.users where id = '33333333-3333-4333-8333-333333333333';" >/dev/null
psql "${psql_args[@]}" -f "$root/supabase/tests/access-control.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/comment-threads.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/account-preferences.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/student-safety-controls.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/student-polls.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/student-quotes.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/private-messages.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/student-stories.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/community-features.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/private-communities.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/moderation-admin.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/student-verification.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/student-handles-change.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/account-restriction-appeals.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/video-post-media.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/private-message-media.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/private-message-presence.sql"
psql "${psql_args[@]}" -f "$root/supabase/tests/post-audience.sql"
echo "Passed isolated schema and ownership tests. Supabase Auth/Storage API integration still requires a live project."
