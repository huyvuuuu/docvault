# DocVault website deployment on Railway

The root `Dockerfile` builds the Vite website and runs the Express API in one web service. The API serves `frontend/dist`, so the public website and API use the same origin.

## Railway setup

1. Deploy the repository root so Railway can use the root `Dockerfile` and copy both `frontend/` and `backend/`.
2. Generate a public Railway domain and set the healthcheck path to `/api/health`.
3. Attach a persistent volume at `/app/backend/data`. The SQLite database, uploads, previews, and AI attachment files all live there.
4. Keep one service replica while using SQLite and back up the volume regularly.
5. Add the required environment variables below, then deploy again.

The server listens on Railway's `PORT` variable. The frontend and API share the same origin.

The container context excludes the local `backend/data` directory. A new production volume starts empty; the existing local database and files stay on this machine unless a separate data migration is requested.

## Required environment variables

Set these in the hosting provider's secret/environment settings. Do not commit their values.

| Variable | Value |
| --- | --- |
| `GOOGLE_CLIENT_ID` | Google OAuth web client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth web client secret |
| `GOOGLE_CALLBACK_URL` | `https://<public-domain>/api/auth/google/callback` |
| `RESEND_API_KEY` | Resend API key |
| `EMAIL_FROM` | Sender address verified with Resend |
| `APP_URL` | `https://<public-domain>` |
| `JWT_SECRET` | Random secret of at least 32 characters used to sign sessions |

Register `GOOGLE_CALLBACK_URL` as an authorized redirect URI in the Google OAuth client. The host must provide the public domain before this value can be finalized.

Email verification allows one code request per address per minute and at most five requests per address per hour. A code expires after ten minutes, and verification allows five attempts.

## AI features

Chat requests call a separate agent service. Set `AGENT_URL` and `AGENT_INTERNAL_SECRET` to that service's private URL and shared secret. Without an agent service, file management and sign-in can work, but AI chat requests return an error.

## Local setup

Copy `backend/src/config/.env.example` to `backend/src/config/.env`, fill the required values, then run the frontend and backend from their own directories. The `.env` file is ignored by Git.
