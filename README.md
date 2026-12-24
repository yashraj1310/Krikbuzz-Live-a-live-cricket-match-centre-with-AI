# Krikbuzz Live — Real-Time Cricket Match Centre with AI

**Krikbuzz Live** is a full-stack TypeScript cricket match intelligence platform built for real-time sub-second delivery streaming, sequence-accurate WebSocket replay on reconnect, over predictions, AI-moderated live fan chat, PostgreSQL-grounded match Q&A, player analytics, and offline PWA scorecards.

---

## Feature Status Matrix

| Area                               | Requirement Summary                                                                                                                                                                                 | Status               | Key Verification                                                                             |
| :--------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------- | :------------------------------------------------------------------------------------------- |
| **M1 — Auth & Roles**              | Signup/login, Argon2id hashing, Bearer JWT (in memory) + rotating HttpOnly refresh cookies, server-enforced `fan` / `admin` RBAC, Google OAuth 2.0 PKCE                                             | Implemented & Tested | `tests/auth-phase3.test.ts`, `tests/security-phase2.test.ts`, `tests/security-owasp.test.ts` |
| **M2 — Live Feed & Data Model**    | Monotonic integer `seq`, cricket scoring rules (legal balls, wides, no-balls, byes, leg-byes, strike rotation, CRR/RRR) across `T5`, `T10`, `T20`, `ODI`, `CUSTOM`                                  | Implemented & Tested | `tests/cricket-phase4.test.ts`, `tests/db-phase2.test.ts`                                    |
| **M3 — Real-Time & Replay**        | `/ws?matchId=<id>&since=<seq>` fan-out `< 1s`, gapless historical replay before live events with duplicate suppression                                                                              | Implemented & Tested | `tests/realtime-phase5.test.ts` (50-client benchmark)                                        |
| **M4 — Predictions & Leaderboard** | `0-5`, `6-10`, `11+` next-over calls, locked when over starts, 1 per fan per over, `10/3/0` scoring, live leaderboard                                                                               | Implemented & Tested | `tests/predictions-chat-phase6.test.ts`                                                      |
| **M5 — Fan Chat & Moderation**     | Per-match live chat, 5 messages / 10s rate limit (`429`), hybrid AI + deterministic abuse moderation (`422`)                                                                                        | Implemented & Tested | `tests/predictions-chat-phase6.test.ts`                                                      |
| **M6 — Grounded AI**               | Non-blocking async ball commentary, partitioned quota pools, SQL-grounded **Ask the Match** blocking numeric hallucinations + prompt injection                                                      | Implemented & Tested | `tests/ai-phase7.test.ts`, `tests/players-ai-phase4.test.ts`                                 |
| **M7 — Product Quality & UX**      | Responsive mobile-first UI (`390px+`), Light/Dark zero-FOUC theme, Personal Fan Hub, split-screen stadium login, dual-mode Player Comparison (`All-Time` vs `Specific Match`), accessibility basics | Implemented & Tested | `e2e/krikbuzz.spec.ts` (Playwright Chromium)                                                 |
| **G1 — Multi-Instance Scaling**    | Redis Pub/Sub cross-instance WS broadcast + single-leader `demo` simulator lock                                                                                                                     | Implemented & Tested | `tests/realtime-phase5.test.ts`, `docker-compose.yml` (`--profile cluster`)                  |
| **G2 — AI Innings Summary**        | Auto-generated 3 grounded highlights when an innings completes                                                                                                                                      | Implemented & Tested | `tests/ai-phase7.test.ts`                                                                    |
| **Bonus — Push, PWA & Voice**      | Web Push notifications on wickets (`web-push`), offline IndexedDB scorecard + `sw.js`, Voice Ask the Match (Web Speech API)                                                                         | Implemented & Tested | `tests/bonus-phase9.test.ts`, `e2e/krikbuzz.spec.ts`                                         |
| **Engineering & Tests**            | Route code splitting (`React.lazy`), root `ErrorBoundary`, `README`, `ARCHITECTURE`, `TESTING`, [docs/ACCIOJOB_VERIFICATION.md](docs/ACCIOJOB_VERIFICATION.md)                                      | Implemented & Tested | `12` Vitest files (`42` tests) + Playwright Chromium E2E                                     |

---

## Tech Stack

- **Monorepo:** npm workspaces (`packages/shared`, `apps/api`, `apps/web`) + TypeScript 5.9 (strict mode)
- **Backend:** Fastify, native WebSockets (`ws`), Drizzle ORM, PostgreSQL 16.6, Redis 7.4 (`ioredis`), Argon2id, Zod, `web-push`
- **Frontend:** React 19, Vite 8, Tailwind CSS v4, Lucide Icons, IndexedDB offline cache, PWA Service Worker
- **AI Providers:** Pluggable `AIProvider` interface (`MockAIProvider`, `GeminiAIProvider`, `GroqAIProvider`) with Redis daily quota partitioning
- **Testing & CI:** Vitest, Playwright (Chromium), ESLint, Prettier, GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml))

---

## Local Development Setup

### Prerequisites

- Node.js `>= 24.0.0` & npm `>= 11.0.0`
- Docker Desktop (or local PostgreSQL 16 + Redis 7)

### 1. Configure Environment Variables

Copy the placeholder template cleanly and fill in local credentials (**never commit `.env`**):

```powershell
cp .env.example .env
```

All environment variables are documented in [.env.example](.env.example). By default `.env.example` sets `AI_PROVIDER=mock` for zero-cost offline development; see [docs/OAUTH_AND_LLM_SETUP.md](docs/OAUTH_AND_LLM_SETUP.md) for wiring a non-billed Google AI Studio (`gemini`), Groq (`groq`), or Google OAuth 2.0 client.

### 2. Start PostgreSQL & Redis

```powershell
npm ci
npm run infra:up
npm run db:migrate
npm run db:seed
```

### 3. Start API & Frontend Servers

```powershell
# Terminal 1 — Fastify API, WebSocket Hub & Demo Simulator (port 4000)
npm run dev:api

# Terminal 2 — Vite React Client with /api & /ws proxy (port 5173)
npm run dev:web
```

Open `http://localhost:5173/` (use `localhost:5173` rather than `127.0.0.1:4000` directly in local dev mode so Vite serves the React SPA and proxies `/api` and `/ws`).

### Production Single-Origin Container (`Dockerfile` & `render.yaml`)

For production deployment on Render (`render.yaml`) or Docker (`SERVE_WEB_DIST=true`):

```powershell
docker build -t krikbuzz-live .
# Or test 2 API instances + Nginx load balancer behind Redis Pub/Sub:
docker compose --profile cluster up --build
```

On boot, `apps/api/dist/index.js` automatically runs Drizzle SQL migrations and idempotently seeds teams, players, `demo` match, and the admin account before listening on `PORT` (default `4000`).

---

## Test Logins & Roles

- **Fan Account (`role: "fan"`):** Register any email via `POST /api/auth/signup` or `/signup` in the UI (or sign in via Google OAuth when enabled). Public registration unconditionally forces `role: "fan"`.
- **Admin Account (`role: "admin"`):** Idempotently seeded from `.env` (`ADMIN_EMAIL`, default `admin@krikbuzz.local`, and your configured `ADMIN_PASSWORD` >= 12 chars). Admin role unlocks `/admin` and `POST /api/matches/:id/simulate` + `POST /api/admin/matches`. Never commit production passwords to the repository.

---

## Required API & WebSocket Contract

| Method & Path                               | Access                | Purpose                                                                                      |
| :------------------------------------------ | :-------------------- | :------------------------------------------------------------------------------------------- |
| `GET /api/health`                           | Public                | Returns `{ "status": "ok", "checks": { "db": "ok", "redis": "ok" } }`                        |
| `POST /api/auth/signup`                     | Public                | Register fan user → `{ "token", "user" }` + HttpOnly `krikbuzz_rt` cookie                    |
| `POST /api/auth/login`                      | Public                | Password login → `{ "token", "user" }` + HttpOnly `krikbuzz_rt` cookie                       |
| `POST /api/auth/refresh`                    | Cookie                | Rotating refresh session with reuse-breach detection (`SESSION_COMPROMISED`)                 |
| `GET /api/auth/activity`                    | Auth                  | Personal fan prediction score, recent calls, saved AI threads & device counts                |
| `GET /api/auth/google`                      | Public                | Google OAuth 2.0 + PKCE (`S256`) sign-in initiation                                          |
| `GET /api/matches`                          | Public                | List fixtures (`demo` continuous match clearly distinguished from custom matches)            |
| `GET /api/matches/:id`                      | Public                | Full scorecard, batting/bowling tables, and recent deliveries                                |
| `GET /api/matches/:id/balls?since=<seq>`    | Public                | Ordered delivery history with `seq > since`                                                  |
| `WS /ws?matchId=<id>&since=<seq>`           | Public / Optional JWT | Sub-second ball fan-out + buffered gapless catch-up replay                                   |
| `POST /api/matches/:id/predictions`         | Fan/Admin             | Submit `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`), locked on over start              |
| `GET /api/matches/:id/leaderboard`          | Public                | Ranked match prediction standings                                                            |
| `GET / POST /api/matches/:id/chat`          | Public / Auth         | Match chat history & rate-limited (`5 / 10s`) AI-moderated message creation (`422` on abuse) |
| `POST /api/matches/:id/ask`                 | Auth                  | Grounded match Q&A (`{ "answer" }`), plus `POST /ask/stream` SSE & `/ask/conversations`      |
| `POST /api/matches/:id/simulate`            | Admin                 | Inject manual or randomized delivery into a match                                            |
| `GET /api/players` & `/api/players/compare` | Public                | Player directory (`44` seeded players) & dual-mode comparison (`All-Time` or `?matchId=...`) |

All `/api/*` endpoints are also mirrored under `/api/v1/*` via Fastify URL rewriting.

---

## Testing Quick Reference

See [TESTING.md](TESTING.md) and [docs/ACCIOJOB_VERIFICATION.md](docs/ACCIOJOB_VERIFICATION.md) for complete requirement traceability and verification details. Core checks:

```powershell
npm run format:check
npm run build
npm run typecheck
npm run lint
npm test          # 12 Vitest suites (42 tests: engine units, auth, OWASP security, 50-client WS benchmark, AI guardrails)
npm run test:e2e  # Playwright headless Chromium end-to-end journey
```

---

## AI Usage Log

1. **In-App AI Architecture (`GeminiAIProvider` / `MockAIProvider`):**
   - Configured with strict **₹0 free-tier guardrails**: `AI_DAILY_COMMENTARY_CALL_LIMIT=200` (batched 3 balls per request), `AI_DAILY_INTERACTIVE_RESERVE=300` (dedicated to **Ask the Match** and chat moderation so simulator loops never starve user requests), XML prompt delimiters (`<verified_data>`, `<user_question>`), and a post-generation SQL numeric validator that intercepts unsupported numbers.
   - Local live verification tested against `gemini-4-hydrogen:generateContent` (`x-goog-api-key`) with `ball_commentary` generation verified asynchronously in PostgreSQL; Vitest and CI execute deterministically against `MockAIProvider` (`AI_PROVIDER=mock`) with simulated quota-exhaustion and hallucination-interception tests.
2. **Engineering Assistance Transparency:**
   - AI coding assistance (Antigravity) was used to draft architecture documentation, modular TypeScript routes/components, Drizzle migrations, Vitest suites, and Playwright E2E checks. All generated code, database migrations, security controls, and UI flows were inspected, executed, and verified directly against local Docker PostgreSQL/Redis and headless Chromium.

---

## Milestone Development Log

- **Day 1 (Dec 24):** Repository audit, CI fix (`--requirepass` Redis + `permissions: contents: read`), Render TLS/CORS auto-wiring, route-level `React.lazy` bundle splitting (`296.13 kB` main chunk), root `ErrorBoundary`, zero-401 session hint cookie, decoupled dashboard filters, stale-request guards, multi-format cricket unit suite (`12` Vitest files / `42` tests), Playwright E2E + production `Dockerfile` verification, and [docs/ACCIOJOB_VERIFICATION.md](docs/ACCIOJOB_VERIFICATION.md).
