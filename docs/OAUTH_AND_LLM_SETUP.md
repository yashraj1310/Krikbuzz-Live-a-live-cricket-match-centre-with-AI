# Owner Configuration Guide: Google OAuth 2.0, Zero-Cost LLM APIs, Render & Docker

**Strict Rule:** Never commit real keys to Git or paste them into source files. Set all secrets strictly inside `.env` (local) or Render Environment Variables (production).

---

## 1. Zero-Cost Live LLM APIs (`AI_PROVIDER=gemini` or `groq`)

Right now `.env` defaults to `AI_PROVIDER=mock` (zero external API traffic). Both adapters are already built and validated in `apps/api/src/ai/providers.ts`.

### Option A: Google Gemini Free Tier (Google AI Studio)

1. Open Google AI Studio manually in your browser (`https://aistudio.google.com/`), verify current free-tier / non-billed RPM/RPD limits and privacy terms without enabling billing.
2. Create an API key on a **non-billed free project** (`x-goog-api-key` supports both standard `AIza...` keys and `AQ.` AI Studio auth keys against `:generateContent`).
3. Add to `.env` (local) or Render dashboard:
   - `AI_PROVIDER=gemini`
   - `GEMINI_API_KEY=<your-free-key>`
   - `GEMINI_MODEL=<verified-free-model-id>` (verify free-tier eligibility and quota in AI Studio's Usage/Rate Limits view; keep `AI_PROVIDER=mock` when leaving the demo simulator running idle to preserve daily RPD)
   - Keep `AI_DAILY_COMMENTARY_CALL_LIMIT=200` and `AI_DAILY_INTERACTIVE_RESERVE=300` so background commentary never exhausts _Ask the Match_ or chat moderation.

### Option B: Groq Free Developer Tier

1. Sign in manually at `https://console.groq.com/` and verify free-tier rate limits.
2. Add:
   - `AI_PROVIDER=groq`
   - `GROQ_API_KEY=<your-free-key>`
   - `GROQ_MODEL=<verified-free-model-id>`

---

## 2. Google OAuth 2.0 Setup

1. Open Google Cloud Console (`https://console.cloud.google.com/`) → **APIs & Services → Credentials → Create OAuth Client ID (Web application)**.
2. Set **Authorized JavaScript origins**:
   - Local dev: `http://localhost:5173`
   - Production Render: `https://<your-render-service>.onrender.com`
3. Set **Authorized redirect URIs**:
   - Local dev: `http://localhost:5173/api/auth/google/callback`
   - Production Render: `https://<your-render-service>.onrender.com/api/auth/google/callback`
4. Set environment variables:
   - `GOOGLE_CLIENT_ID=<client-id>`
   - `GOOGLE_CLIENT_SECRET=<client-secret>`
   - `GOOGLE_REDIRECT_URI=<matching-redirect-uri>`
5. Restart `dev:api` — the login page automatically switches from _Awaiting OAuth Keys_ to active **Continue with Google**.

---

## 3. Manual Render Deployment Steps (Using `render.yaml` & `Dockerfile`)

1. Push your workspace cleanly to your own GitHub repository manually (confirm `.env` is ignored via `git status`).
2. In Render Dashboard:
   - Create **Managed PostgreSQL** (`krikbuzz-postgres`) and **Render Key Value / Redis** (`krikbuzz-redis`) or deploy via Blueprint (`render.yaml`).
   - Create a **Docker Web Service** pointing to the repo root `Dockerfile`.
   - Configure environment variables (`NODE_ENV=production`, `SERVE_WEB_DIST=true`, `CORS_ORIGIN=https://<your-app>.onrender.com`, `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `VAPID_*`, and optional `AI_PROVIDER` / `GOOGLE_*`).
3. Verify live deployment:
   - `GET https://<your-app>.onrender.com/api/health` returns `{"status":"ok",...}`.
   - Open `https://<your-app>.onrender.com/match/demo` and verify live WebSocket deliveries + Light/Dark theme + Predictions + Chat + Ask AI.
   - **Note on Render Free Tier:** Verify in Render docs/dashboard whether Free Web Services spin down after 15 minutes of inactivity (wakes up automatically on visit; simulator resumes inside ~2.5s) and check Free Postgres expiration dates.

---

## 4. Docker Basics Explained (Your Post-Project Guide)

Look at your `D:\Projects\Krikbuzz\docker-compose.yml` to understand the 4 building blocks we used:

1. **Image vs Container:** An _image_ (like `postgres:16.6-alpine` or our `Dockerfile` output) is an immutable read-only blueprint of OS + software. A _container_ (`krikbuzz-postgres`) is a live running instance created from that image.
2. **Ports (`127.0.0.1:5432:5432`):** Maps container port `5432` strictly onto your local loopback (`127.0.0.1`) so your local Node backend talks to Postgres while keeping your LAN/internet unexposed.
3. **Named Volumes (`krikbuzz_postgres_data`, `krikbuzz_redis_data`):** Containers are ephemeral by design; mounted _volumes_ store database files permanently on `D:\DockerData` so `docker compose down` or container restarts **never erase** data (`docker compose down -v` would delete volumes — never run `-v`).
4. **Multi-Stage `Dockerfile`:** Stage 1 (`builder`) installs devDependencies and compiles TypeScript + Vite; Stage 2 (`runner`) copies ONLY production dependencies and compiled `dist/` into a slim image running as non-root `USER node`.
5. **Multi-Instance Cluster Profile (`--profile cluster`):** `docker compose --profile cluster up --build` starts `api-1` + `api-2` behind `nginx` (`infra/nginx.conf`), sharing Postgres and Redis Pub/Sub to demonstrate horizontal scaling (`G1`).
