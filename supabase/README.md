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
- Account creation does **not** prove student status or school membership. The school field is self-reported.
- Open-account posts, comments, profiles, community membership, likes, and reposts are public. Protected-account content is visible only to approved followers. Posts are not encrypted private messages.
- Bookmarks are readable only by their owner. Notifications are readable only by their recipient.
- Reports are readable by their author and provisioned moderators. Normal users cannot grant themselves moderator status.
- Open accounts use the public `post-media` bucket. Protected accounts use the separate `protected-post-media` bucket; Storage policies allow only the owner and approved followers to create signed image links. Turning an account private does not revoke previously shared public image URLs or copies.
- Row Level Security and column-specific privileges enforce ownership independently of the interface.
- The email-address check and hourly posting limits are basic safeguards, not a complete automated moderation service.

## Current implementation scope

The student site implements email sign-in, signup with generated identities, email-confirmation flow, password recovery, public feed and profiles, posts with image uploads and content warnings, likes, replies, reposts, private bookmarks, following, search, in-app notifications, community membership, profile settings, protected accounts with follow requests, protected post images, notification preferences, and reduced-motion/accessibility preferences. The separate staff console adds MFA-gated report review, internal notes, assignments, temporary restrictions, post/comment visibility actions, staff roles, and audit history.

The account privacy migration adds `account_preferences`, `follow_requests`, private profile/post policies, and protected media storage. Apply it in timestamp order after the existing short-handle migration.

## Moderator and administrator access

`202612010004_moderation_admin_security.sql` adds explicit moderator roles, an MFA check based on Supabase Auth's `aal2` claim, a protected report queue, staff-only case notes and assignments, temporary account restrictions, post/comment hide-and-restore actions, and an append-only audit trail. `202612010005_moderator_deactivation.sql` revokes staff access without deleting their historical case notes. Apply both after the earlier account migrations.

The separate staff console is the `RUNSecrets Admin` artifact at `/runsecrets-admin/`. It uses the public Supabase key and the signed-in staff member's session; no service-role key is shipped to the browser. Staff must enroll or verify a TOTP authenticator before the database returns privileged data. Administrators can search anonymous handles, review reports, set limited temporary restrictions, and manage non-admin staff roles. The console never queries Auth emails or private messages.

Never grant the first administrator from browser code. Bootstrap an approved, confirmed Auth account through a trusted operator connection only after the MFA-gated database migration is applied. Verify password-only access remains denied. The first administrator must complete authenticator enrollment before using staff tools.

The full product brief still calls for features that are **not implemented yet**: phone/SMS authentication, verified student eligibility, polls, video/voice uploads, quote reposts, editable replies, controlled identity changes, story publishing and expiry, private and community-specific feeds, anonymous private messaging, block/mute controls, advanced audience controls, appeals, push notifications, account deletion and active-session management, and expanded settings/help/legal pages.

Do not advertise those features as available or treat this foundation as production-ready until those flows and live access-control tests have been completed.
