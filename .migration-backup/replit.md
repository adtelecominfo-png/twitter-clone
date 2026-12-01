# Running this project on Replit

## Preview the website

The Replit preview runs the React frontend on port 5000:

```sh
npm run dev --prefix frontend
```

The redesigned frontend connects directly to Supabase. It does not need the imported Express/MongoDB backend running.

## Backend configuration

Apply the SQL migration and configure Supabase following `supabase/README.md`. The frontend needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (or the legacy anon key). Do not use a service-role key in browser code. Until configured, the app shows a clear setup notice and does not simulate successful accounts or posts.

## Production build

```sh
npm run build
```

This builds the frontend into `frontend/dist`. A static deployment of that folder contains only the website assets, not Replit configuration or development tooling. Supabase hosts authentication, database, and storage separately.

## GitHub export

Run `npm run export:github` to prepare `generated-artifacts/runsecrets-github`. This contains website source, public configuration examples, and Supabase migrations; it excludes Replit configuration, agent files, dependencies, and secrets. No remote push or deployment has been performed.

## Administrative Supabase access

`SUPABASE_ACCESS_TOKEN` is for operator-only Management API setup, not the running website. Never expose it through a `VITE_` variable, browser code, or GitHub export. Apply tracked migrations only to the project identified by the configured Supabase URL. Keep email confirmation enabled, preserve existing authentication redirects, and add the eventual production domain before launch.

## Verification

- `node --test scripts/database-readiness.test.mjs`: checks setup-state handling without a network connection.
- `npm run test:supabase`: runs schema and ownership checks in an isolated temporary PostgreSQL instance.
- `node scripts/test-preview.mjs`: checks public pages, guest guards, and mobile layouts.
- `RUN_SUPABASE_LIVE_TESTS=1 node scripts/test-supabase-live.mjs`: explicitly opts into temporary live-account tests against the configured project. Requires operator access to create and remove test users and uploads. Privileged keys stay in memory and are never logged or saved. Cleanup runs even after assertion failures; investigate any cleanup failure before rerunning.
- Add `RUN_RESPONSIVE_AUDIT=after` to the live test command to capture public/auth screens and populated feed, post, profile, settings, search, community, bookmark, notification, and safety screens at phone, tablet, and desktop widths. Reports check clipped content, mobile input sizing, and touch controls; screenshots and reports stay in ignored `generated-artifacts/responsive-audit/`. Inspect the images too—overflow measurements alone are insufficient. `RUN_RESPONSIVE_STATES_ONLY=1` limits the added audit to menus, confirmation/report forms, replies, image drafts, and short-screen focus states.

Live tests confirm temporary accounts directly through the administrative API without sending email. They do not verify confirmation-email delivery. Production SMTP configuration and an actual inbox confirmation/recovery test remain required before opening registration to students.
