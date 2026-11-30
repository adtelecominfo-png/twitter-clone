# Running this project on Replit

## Preview the website

The Replit preview runs the React frontend on port 5000:

```sh
npm run dev --prefix frontend
```

The frontend proxies `/api` requests to `http://127.0.0.1:5001`. The backend can be started separately on that port with `PORT=5001 npm run dev` once its environment is configured.

## Backend configuration

Copy `.env-sample` to `.env` and provide the required MongoDB and Cloudinary values before starting the backend. Do not commit `.env` or put credentials in source code.

## Production build

```sh
npm run build
```

This builds the frontend into `frontend/dist`. A static deployment of that folder contains only the website assets; the Express API and MongoDB-backed features require a separately hosted backend and database.
