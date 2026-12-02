# Connect RUNSecrets to Supabase

RUNSecrets uses **Supabase Auth, Postgres with Row Level Security, and Storage** for the new frontend. The imported Express/MongoDB code remains as reference; it is not used by the new application.

## Project setup

1. Create or choose your Supabase project.
2. Apply the SQL files in `migrations/` in filename order to a **new project**, using the Supabase SQL editor or your usual migration process. Review migrations before applying them to an existing database.
3. Enable email/password authentication. Keep email confirmation enabled.
4. Set your Auth Site URL to the app's URL. Add the development and eventual production URLs to the redirect allowlist, including `/reset-password`.
5. Configure your email delivery provider and Supabase Auth rate limits for production.
6. Set these environment variables in Replit Secrets or your hosting provider:

   ```
   VITE_SUPABASE_URL
   VITE_SUPABASE_PUBLISHABLE_KEY
   ```

   A legacy `VITE_SUPABASE_ANON_KEY` is also supported. Only the publishable/anon key belongs in the frontend. **Never use a service-role or secret key in a `VITE_` variable.**

7. Restart the frontend after setting environment variables.

For local development, the same public configuration can be provided in `frontend/.env.local`; do not commit it.

## Realtime

The frontend listens for changes to posts, comments, likes, reposts, and the signed-in student's notifications. The second migration enables these five tables in the `supabase_realtime` publication without adding unrelated tables. Supabase still checks Row Level Security for subscribers. The normal query and refresh flows work even without realtime enabled.

## Administrative setup

An operator can also apply migrations through the Supabase Management API using a project-scoped personal access token. Store `SUPABASE_ACCESS_TOKEN` only as a server-side development secret; never prefix it with `VITE_`, put it in frontend files, or include it in an export. Database inspection needs **Database / Read only**, applying tracked migrations needs **Migrations / Read and write**, and configuring authentication redirects needs **Auth config / Read and write**. Revoke short-lived setup tokens when they are no longer needed.

Preserve email confirmation and existing redirect entries when configuring authentication. Development redirects are not production configuration: update the Site URL and add the final website domain before launch.

## RUNSecrets email branding

`templates/confirmation.html` and `templates/recovery.html` contain the site's branded authentication emails, with the required `{{ .ConfirmationURL }}` links. Use these instead of the default email designs.

**A custom SMTP provider is required on this project's current Supabase plan.** The Management API rejected template changes while the default sender was in use. The template files are prepared, but they are **not applied to live emails yet**. Choosing an email provider was deferred by the user. Do not report branded delivery as active until custom SMTP is configured and the templates have been successfully saved and checked.

After SMTP is configured, set the confirmation subject to `Confirm your RUNSecrets account`, the recovery subject to `Reset your RUNSecrets password`, and apply the matching HTML content. Keep email confirmation enabled. Test actual inbox delivery and recovery separately; creating administrator-confirmed test users does not send or verify email.

## Google sign-in

The app uses Supabase's Google OAuth flow and an `/auth/callback` route. It checks the public Auth settings before offering an enabled Google button. Google is not configured in the current project, so the button explains that setup is required rather than starting a broken redirect.

To enable it, create a **Web application** OAuth client in Google Cloud and use the callback URL shown in Supabase's Google provider settings as its authorized redirect URI. Supply the client ID and client secret through the secure workspace secrets flow as `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`. An operator can then set `external_google_enabled`, `external_google_client_id`, and `external_google_secret` using the Supabase Management API. Never put the Google client secret in `VITE_` variables or website source.

Preserve nonce checks and email confirmation. The existing identity trigger deliberately ignores Google's real name and avatar when creating public profiles. Enable only the normal identity scopes, and verify the actual consent-and-callback flow with an authorized Google account before claiming Google sign-in is tested.

## Data boundaries

The comment-thread migration adds direct parent links and server-maintained reply counts while preserving existing comments as top-level comments. Parent links must point to a comment on the same post. Reply counts cannot be supplied by clients. Replies notify the comment author without duplicating the post owner's notification, and removing a parent comment preserves other students' replies rather than cascading their deletion.

- Email, password, and recovery information live only in Supabase Auth.
- Public profiles contain a generated alias, username, avatar seed, bio, school label, and join date.
- Identities are created by a database trigger, not accepted from a signup form.
- Account creation does **not** prove student status or school membership. The school field is self-reported; only an approved school-review request sets the public verified-student badge.
- Open-account posts, comments, profiles, community membership, likes, and reposts are public. Protected-account content is visible only to approved followers. Posts are not encrypted private messages.
- Bookmarks are readable only by their owner. Notifications are readable only by their recipient.
- Reports are readable by their author and provisioned content moderators. School reviewers cannot open the content-report queue. Normal users cannot grant themselves staff status.
- Verification requests store a school-issued email only while pending. MFA-protected admins and school reviewers see the pending request, not the student's sign-in email, legal identity, or private messages. The school email is erased on decision; no student-ID documents or automatic email confirmation are collected.
- Open accounts use the public `post-media` bucket. Protected accounts use the separate `protected-post-media` bucket; Storage policies allow only the owner and approved followers to create signed media links. Private-community uploads remain in the member-only `private-community-media` bucket. Turning an account private does not revoke previously shared public media URLs or copies.
- Row Level Security and column-specific privileges enforce ownership independently of the interface.
- The email-address check and hourly posting limits are basic safeguards, not a complete automated moderation service.

## Current implementation scope

The student site implements email sign-in, signup with generated identities, email-confirmation flow, password recovery, public feed and profiles, posts with image/video uploads and content warnings, anonymous single-choice polls, likes, editable replies, simple and quote reposts, private bookmarks, following, search, in-app notifications, public and moderator-approved private communities, community-specific posts and polls, protected community media, text/image/video stories that expire after 24 hours, story reactions and private replies, private story-view counts, story reporting, editable profiles and anonymous handles, protected accounts with follow requests, block and mute controls, protected post media, private text/photo/video/voice messages with participant-only media, private typing and online indicators with opt-out controls, sent/delivered receipts, message requests, message privacy settings, notification preferences, reduced-motion/accessibility preferences, and manual student-verification requests with public approval badges. The separate staff console adds MFA-gated report review, internal notes, assignments, temporary restrictions and appeals, post/reply/story visibility actions, content-moderator and school-reviewer roles, student-verification review, and audit history.

The account privacy migration adds `account_preferences`, `follow_requests`, private profile/post policies, and protected media storage. Apply it in timestamp order after the existing short-handle migration.
`20261202142150_private_message_media.sql` adds a private Storage bucket and participant-scoped photo, video, and voice-note attachments for accepted conversations. It keeps first-contact requests text-only, validates attachment ownership in the database, stores only an object path and media kind in each message, and clears the link when a sender deletes a message. The account-deletion function removes media for every conversation that is deleted with the account.

`20261202145137_private_message_presence.sql` adds private Realtime authorization for conversation typing and presence, a per-account setting that hides online status, and a delivered timestamp updated only when the receiving student opens the conversation. `20261202150227_private_message_realtime_authorization.sql` scopes channel authorization to the exact topic and covers Supabase's presence-channel checks. `20261202150637_private_presence_partner_privacy.sql` enforces both partners' activity-status choices inside the database policy.

`202612010006_student_blocks_and_mutes.sql` adds private block and mute lists; `202612010007_block_changes_via_rpc.sql` routes block/unblock writes through a caller-scoped database function. Blocking hides both profiles and their content from one another, removes both directions of follows and pending requests, and serializes relationship changes to prevent concurrent re-follow races. Unblocking does not restore the removed follows. Muting hides the selected account's posts, replies, interactions, and notifications only for the student who muted them. The private lists are returned through an authenticated, caller-scoped database function.

`202612010008_secure_student_polls.sql` adds text polls with two to four choices, durations from one hour to seven days, and one changeable vote per student. Ballots are never readable through the browser API. Students see aggregate results after they vote; everyone can see results when the poll closes. Poll access follows post privacy, blocking, muting, account restrictions, and moderation visibility.

`202612010009_edit_own_comments.sql` allows students to edit only the text of their own visible replies. The database sets the public edited timestamp, keeps reply counts and thread links fixed, and re-runs the contact-information check on every edit.

`202612010010_secure_quote_reposts.sql` creates quote posts through a server-validated function, counts visible quotes, and rechecks source access every time a quote is displayed. When a source becomes private or moderated, its body and media stop appearing inside existing quotes; content notes remain intact.

`202612010011_secure_anonymous_direct_messages.sql` adds one-to-one text conversations, first-contact requests, accept/decline flows, unread counts, soft deletion, in-app notifications, message permissions, and per-user notification settings. Message rows are readable only by conversation participants, and block/mute or private-account access rules can close an existing thread.

`202612010012_secure_student_stories.sql` adds 24-hour text, image, and video stories, audience settings, private media storage, aggregate-only viewer counts, reactions, private replies, report-queue integration, staff moderation, and story notifications. Expired stories leave the feed immediately; each student’s expired story records and owned media are cleaned up the next time they load stories.

`202612010013_story_submission_safeguards.sql` limits accounts to 20 stories per 24 hours and rejects email addresses in story text and captions.

`202612010014_community_feeds_and_creation.sql` adds community pages, moderator-managed descriptions and rules, community-targeted posts and polls, and membership checks for posting.

`202612010015_private_community_access.sql` adds public/private visibility, moderator-approved join requests, member-only community feeds and polls, private image storage, and membership privacy. It also prevents quoting private posts outside their circle. Existing public circles with posts cannot be converted to private because that content may already have been copied or exposed; private circles containing protected uploads cannot be made public without republishing those files with consent.

`202612010016_private_message_replies_reactions.sql` adds in-conversation replies and a small set of reactions. Reply targets must be active messages in the same conversation; reactions are returned as counts and a per-viewer selection, never as participant identities. Deleted messages lose their reactions while replies keep a safe “message deleted” reference.

`202612010017_private_message_reporting.sql` adds participant-submitted message reports with a private evidence snapshot, MFA-gated review in the separate admin app, and admin-only hide/restore actions. Reported content is shown to staff through the case queue only; there is no general staff inbox or conversation browser.

`202612010018_story_report_types.sql` marks new story reports with their explicit target type so the shared case queue classifies them consistently.

`202612010019_student_verification_review.sql` adds a private manual-review queue, a public verified-student flag that only MFA-authorized reviewers can change, and a dedicated school-reviewer role. School reviewers cannot access general moderation reports, account search, or audit history. The submitted school email is deleted when a decision is recorded. This flow does not send verification email; reviewers must independently confirm enrollment before approving a request.

`202612010020_change_student_handle.sql` allows a student to choose a new 3–24 character public handle once every 30 days. Handle writes go through a validated RPC; old handles are reserved without an owner-to-alias lookup, so old profile URLs stop working rather than revealing a redirect to the new identity. Existing posts and replies display the current handle, and screenshots or copied content are not changed.

`202612010021_account_restriction_appeals.sql` lets a restricted student submit one private appeal for each active restriction from Account settings. Only the student can read their own submission; only an MFA-approved administrator can review it. Accepting an appeal removes only the restriction it refers to, while changed or expired restrictions are closed as superseded. Every staff decision is audited.

`202612010022_video_post_media.sql` enables MP4 and WebM post uploads up to 50 MB in the existing public, protected-account, and private-community buckets. It preserves bucket visibility, checks that each post references the expected private storage path, and allows members with public accounts to attach media in private communities.

`20261202142150_private_message_media.sql` adds image, video, and voice-note attachments to accepted private conversations. Message files remain in a private bucket; both conversation members can view an active attachment, while senders can manage only their own uploaded file. Report snapshots identify attachment type without exposing media to the general staff console.

`20261202145137_private_message_presence.sql` adds private Realtime typing and online status. Only conversation members can join those topics, and students can hide their online status and stop receiving other students’ online status. Opening a conversation marks its incoming messages delivered.
`20261202150227_private_message_realtime_authorization.sql` keeps message rows topic-scoped while authorizing private typing and presence channels. `20261202150637_private_presence_partner_privacy.sql` ensures a student cannot read a partner's online status when that partner opted out, even if an old presence event remains in the channel.

## Moderator and administrator access

`202612010004_moderation_admin_security.sql` adds explicit moderator roles, an MFA check based on Supabase Auth's `aal2` claim, a protected report queue, staff-only case notes and assignments, temporary account restrictions, post/comment hide-and-restore actions, and an append-only audit trail. `202612010005_moderator_deactivation.sql` revokes staff access without deleting their historical case notes. Apply both after the earlier account migrations.

The separate staff console is the `RUNSecrets Admin` artifact at `/runsecrets-admin/`. It uses the public Supabase key and the signed-in staff member's session; no service-role key is shipped to the browser. Staff must enroll or verify a TOTP authenticator before the database returns privileged data. Administrators can search anonymous handles, review reports, set limited temporary restrictions, and manage non-admin staff roles. The console never queries Auth emails or unreported private conversations; reported messages are available only in their individual case records.

Never grant the first administrator from browser code. Bootstrap an approved, confirmed Auth account through a trusted operator connection only after the MFA-gated database migration is applied. Verify password-only access remains denied. The first administrator must complete authenticator enrollment before using staff tools.

## Account deletion and session controls

The student settings page distinguishes signing out on this device from revoking other sessions. Supabase refresh tokens for revoked sessions are invalidated, while existing access-token JWTs can remain valid until they expire.

The student self-service deletion endpoint lives in `functions/delete-account/`. Deploy it to the same Supabase project with the Supabase CLI (`supabase functions deploy delete-account --project-ref <project-ref>`). Keep `SUPABASE_ACCESS_TOKEN` in the operator's secure environment; never put it in app source or GitHub. Supabase provides the function's service-role secret at runtime. The function requires an authenticated JWT and an Auth sign-in within the last ten minutes, checks for staff access, deletes the student's owned media and media in private conversations being removed, and then hard-deletes their Auth account so profile-owned rows cascade. Staff are refused to preserve moderation audit history.

The UI requires the exact word `DELETE` and explains the cascade before submission. Other students' posts inside a community are preserved: communities created by the deleted account remain, with `created_by` cleared before deleting the profile. Replies attached to posts by the deleted student, private-conversation history, and the student's own posts and replies are removed. Public copies and screenshots cannot be recalled. Test the function only with `RUN_SUPABASE_LIVE_TESTS=1 TEST_APP_URL=http://localhost:80 pnpm run test:live:account-lifecycle`; it creates temporary accounts, content and media, deletes only its own temporary student, and removes remaining fixtures in cleanup.

The remaining requested features that are **not implemented yet** include voice posts, advanced post-audience controls beyond the existing account/community visibility rules, push notifications, and expanded settings/help/legal pages. Student verification is manual review, not automatic proof of enrollment. Phone-number sign-up, phone-number login, and SMS are excluded from RUNSecrets scope at the user's request.

Do not advertise those features as available or treat this foundation as production-ready until those flows and live access-control tests have been completed.
