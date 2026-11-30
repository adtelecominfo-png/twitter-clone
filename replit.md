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

This builds the frontend into `frontend/dist`. A static deployment of that folder contains only the website assets, not Replit configuration or development tooling. Supabase hosts authentication, database, and storage separately. The GitHub repository export/push preference has not yet been clarified; no remote push or deployment has been performed.
