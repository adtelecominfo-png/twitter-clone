# RUNSecrets

Student conversations with anonymous public identities, built with React and the existing external Supabase project.

## Preview the website

Start the managed workflow `artifacts/runsecrets: web`. The website lives in `artifacts/runsecrets/`, at preview path `/`; Vite uses the workflow's `PORT` and `BASE_PATH`. Do not start a duplicate root dev server.

The active website connects directly to Supabase. The imported Express/MongoDB clone was unused and must not be reactivated. The scaffold API, database, and generated client packages may remain unused. Do not push a replacement database schema or convert the external database.

## Supabase configuration

Follow `supabase/README.md` for the existing migration history, Auth templates, and service configuration. The frontend uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (or legacy anon key). Never expose a service-role key or `SUPABASE_ACCESS_TOKEN` to browser code, source, or exports.

The operator token is for authorized administrative setup and temporary live-test fixtures only. Preserve existing data, schema, RLS, triggers, storage, Auth configuration, and redirect entries. Add development redirects only if necessary; never overwrite existing redirects or guess a production domain.

## Verification

- `pnpm run test:unit` — offline readiness, navigation, short-handle and post-metric checks.
- `pnpm run test:supabase` — isolated temporary PostgreSQL schema, ownership, private handle-change/cooldown, account-appeal, video-media, private realtime authorization, activity privacy, and delivery-receipt checks; does not touch live data.
- `pnpm run test:preview` — browser checks of public pages, guest guards and mobile layouts, through the shared preview proxy.
- `RUN_SUPABASE_LIVE_TESTS=1 TEST_APP_URL=http://localhost:80 pnpm run test:live` — authorized temporary live-account checks against the configured Supabase project, including handle change and old-link behavior. Operator keys stay in memory. Test accounts, temporary handle reservations, and uploads are removed in cleanup; investigate any cleanup failure before rerunning.
- `RUN_SUPABASE_LIVE_TESTS=1 TEST_APP_URL=http://localhost:80 pnpm run test:live:features` — focused live checks for block/mute, anonymous polls, reply editing, quote reposts, private text/photo/video/voice messages, manual student verification with an MFA school reviewer, temporary stories, public community feeds, video-post upload/playback, and restriction appeals; temporary accounts and test factors are removed in cleanup.
- `RUN_SUPABASE_LIVE_TESTS=1 TEST_APP_URL=http://localhost:80 pnpm run test:live:messages` — tests private requests, accepted conversations, text replies, reactions, photo/video uploads, voice recording/playback, participant-only media, real-time typing/online privacy, sent/delivered receipts, and responsive message screens.
- `RUN_SUPABASE_LIVE_TESTS=1 TEST_APP_URL=http://localhost:80 pnpm run test:live:video-posts` — creates a temporary account and generated WebM file, checks upload progress, playback, and 320–1280px layout, then removes the account and media.
- `RUN_SUPABASE_LIVE_TESTS=1 TEST_APP_URL=http://localhost:80 pnpm run test:live:appeals` — specifically exercises the restricted-student appeal form, private ownership, persisted status, and 320–1280px layout using temporary accounts that are deleted afterward.
- `RUN_SUPABASE_LIVE_TESTS=1 TEST_APP_URL=http://localhost:80 pnpm run test:live:account-lifecycle` — tests current-device and other-device session controls, exact deletion confirmation, staff protection, content/media cleanup, preservation of other students’ community posts, and 320–1280px settings layout. Creates temporary accounts and files and deletes them in cleanup; investigate any cleanup failure before rerunning.
- Add `RUN_RESPONSIVE_AUDIT=after` for populated signed-in phone/tablet/desktop screenshots and reports. `RUN_RESPONSIVE_STATES_ONLY=1` limits the added audit to interaction states. Outputs are ignored under `generated-artifacts/`; inspect images, not only overflow measurements.

Live tests confirm temporary accounts directly without sending email. They do not verify inbox confirmation/recovery delivery or production SMTP readiness.

## Website-only GitHub export

Run `pnpm run export:github`. The allowlisted source export is written to ignored `generated-artifacts/runsecrets-github/`. It includes a standalone `frontend/`, public configuration examples, Supabase migrations/templates and setup instructions, without workspace packages, Replit/agent configuration, dependencies, secrets or generated tests. Its README explains standalone installation and static hosting. No remote push or publication is performed.

## Preservation constraints

See `.agents/memory/runsecrets.md` for the user's durable product direction, visual approvals, and interaction-preservation requirements with their rationale. This structural port adds no features; expanded product capabilities remain in the existing feature tasks.
