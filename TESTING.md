# Testing & Verification Guide — Krikbuzz Live

Every requirement and security boundary in Krikbuzz Live is verified by automated tests across formatting, TypeScript builds, linting, Vitest integration/unit suites, OWASP checks, and Playwright browser end-to-end runs.

---

## Quick Verification Commands

```powershell
# 1. Code formatting & static quality
npm run format:check
npm run build
npm run typecheck
npm run lint

# 2. Backend, engine, security, AI guardrail & 50-client WS load suite (Vitest)
npm test

# 3. End-to-End browser tests (Playwright Chromium on built SPA + Live API)
npm run test:e2e

# 4. Production dependency vulnerability audit
npm audit --omit=dev --audit-level=high
```

> **Note on Zero-Cost Test Isolation:** [vitest.config.ts](vitest.config.ts) sets `AI_PROVIDER: 'mock'` and [playwright.config.ts](playwright.config.ts) injects `AI_PROVIDER: 'mock'` so running the automated test suite never hits external Gemini/Groq quotas even when live credentials are configured in `.env`.

---

## Test Suite Inventory

| Test File                               | Scope Covered                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| :-------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/foundation.test.ts`              | Environment schema validation, cricket format constants, PostgreSQL connectivity, Redis auth + `NOAUTH` rejection                                                                                                                                                                                                                                                                                                                                                        |
| `tests/db-phase2.test.ts`               | Drizzle SQL migrations, schema `CHECK`/`UNIQUE` constraints, idempotent seed (`44` players, teams, admin, `demo` match)                                                                                                                                                                                                                                                                                                                                                  |
| `tests/auth-phase3.test.ts`             | Signup/login, Argon2id verification, unconditional server `fan` enforcement, CORS restrictions, auth rate limiting (`429`)                                                                                                                                                                                                                                                                                                                                               |
| `tests/security-phase2.test.ts`         | Refresh token rotation, immediate JWT `jti` revocation, token reuse breach detection (`SESSION_COMPROMISED`), session IDOR protection, Google OAuth CSRF/PKCE checks, `GET /api/auth/activity`, data export & self-deletion                                                                                                                                                                                                                                              |
| `tests/security-owasp.test.ts`          | SQLi/XSS neutralization, error redaction, protected routes, prototype pollution & malformed payload rejection                                                                                                                                                                                                                                                                                                                                                            |
| `tests/cricket-unit.test.ts`            | Pure cricket scoring unit tests across `T5`, `T10`, `T20`, `ODI`, and `CUSTOM` formats: extras (`wide`, `no_ball`, `bye`, `leg_bye`), pre-increment over numbering, strike rotation, chase end, and `10/3/0` prediction scoring                                                                                                                                                                                                                                          |
| `tests/cricket-phase4.test.ts`          | Concurrency-safe `SELECT FOR UPDATE` sequence allocation (`10` parallel deliveries), legal overs vs wides/no-balls, over prediction settlement, cycle resets                                                                                                                                                                                                                                                                                                             |
| `tests/realtime-phase5.test.ts`         | `/api/matches`, `/balls?since`, Admin RBAC on `/simulate`, **50 simultaneous WebSocket clients < 1s fan-out benchmark**, buffered reconnect replay without gaps/duplicates, 2-instance Redis Pub/Sub (`G1`)                                                                                                                                                                                                                                                              |
| `tests/predictions-chat-phase6.test.ts` | Concurrent duplicate prediction blocking (`10` parallel → `1` created, `9` rejected), started-over locking, live leaderboard updates, chat `5/10s` rate limit (`429`), moderation (`422`) with zero WS leak                                                                                                                                                                                                                                                              |
| `tests/ai-phase7.test.ts`               | Async non-blocking commentary, honest `unavailable_quota` status, **Ask the Match** SQL grounding, prompt-injection refusal, unsupported numeric hallucination interception, commentary/interactive quota partitioning, `G2` innings highlights                                                                                                                                                                                                                          |
| `tests/players-ai-phase4.test.ts`       | Player directory filtering (`q`, `teamId`, `role`, `format`), `#18` profile calculations, dual-mode player comparison (`All-Time` & `matchId` scoped), persisted AI conversation threads + IDOR protection + SSE streaming                                                                                                                                                                                                                                               |
| `tests/bonus-phase9.test.ts`            | VAPID wicket-only Web Push notifications, expired `410` endpoint pruning, PWA manifest & service worker checks                                                                                                                                                                                                                                                                                                                                                           |
| `e2e/krikbuzz.spec.ts`                  | Full Chromium user journey: Light/Dark persistence, Signup → Dashboard `/`, cookie reload (`0` localStorage JWTs), Personal Fan Hub visibility, Demo Match Centre, Scorecard table, Over Predictions, Chat + `422` block, SSE Ask AI, Offline IndexedDB scorecard + reconnect, Player profile + Dual-Mode comparison (`Specific Match` & role filters), self-delete cleanup, `390x844` mobile layout (`<= 2px` overflow) across `/`, `/login`, `/compare`, `/match/demo` |
