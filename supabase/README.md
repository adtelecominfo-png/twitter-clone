# Connect RUNSecrets to Supabase

RUNSecrets uses **Supabase Auth, Postgres with Row Level Security, and Storage** for the new frontend. The imported Express/MongoDB code remains as reference; it is not used by the new application.

## Project setup

1. Create or choose your Supabase project.
2. Apply `migrations/202611300001_runsecrets_core.sql` to a **new project** in the Supabase SQL editor, or use your usual Supabase CLI migration process. Review the migration before applying it to an existing database.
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

The frontend listens for changes to posts, comments, likes, reposts, and the signed-in student's notifications. Enable these five tables in the `supabase_realtime` publication through Supabase's replication settings. The normal query and refresh flows work even without realtime enabled.

## Data boundaries

- Email, password, and recovery information live only in Supabase Auth.
- Public profiles contain a generated alias, username, avatar seed, bio, school label, and join date.
- Identities are created by a database trigger, not accepted from a signup form.
- Account creation does **not** prove student status or school membership. The school field is self-reported.
- All posts, comments, profiles, community membership, likes, and reposts in this initial schema are public. Posts are not encrypted private messages.
- Bookmarks are readable only by their owner. Notifications are readable only by their recipient.
- Reports are readable by their author and provisioned moderators. Normal users cannot grant themselves moderator status.
- The public `post-media` bucket is for public post images only, not private conversations or confidential evidence.
- Row Level Security and column-specific privileges enforce ownership independently of the interface.
- The email-address check and hourly posting limits are basic safeguards, not a complete automated moderation service.

## Current implementation scope

This foundation implements email sign-in, signup with generated identities, email-confirmation flow, password recovery, public feed and profiles, posts with image uploads and content warnings, likes, replies, reposts, private bookmarks, following, search, in-app notifications, community membership, and public profile settings.

The full product brief also calls for features that are **not implemented yet**: phone/SMS authentication, verified student eligibility, polls, video/voice uploads, quote reposts, threaded/editable replies, controlled identity changes, story publishing and expiry, private and community-specific feeds, private messaging, block/mute controls, advanced audience controls, comprehensive content moderation and appeals, push notifications, account deletion and active-session management, and a separate secured admin application with MFA.

Do not advertise those features as available or treat this foundation as production-ready until those flows and live access-control tests have been completed.
