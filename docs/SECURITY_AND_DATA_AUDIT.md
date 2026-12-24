# Security, Database & Data Privacy Architecture Audit

**Project:** Krikbuzz Live  
**Date:** 2026-12-21  
**Status:** Security Hardening & OWASP Regression Verified Locally

---

## 1. Authentication & Session Lifecycle

| Control                                      | Implementation                                                                                                                                                                                                                                              | Location                                                                                      |
| :------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- |
| **Password Hashing**                         | Argon2id (`19 MiB` RAM, `t=2`, `p=1`) + dummy verification on missing email against timing side-channels                                                                                                                                                    | `apps/api/src/auth/password.ts`                                                               |
| **Access Tokens**                            | Short-lived HS256 JWT (`issuer: krikbuzz-live`, `audience: krikbuzz-api`) embedding UUID `jti`; stored strictly **in browser memory** (`useAuth.ts`), never in `localStorage`                                                                               | `apps/api/src/auth/jwt.ts`, `apps/web/src/hooks/useAuth.ts`                                   |
| **Session Tracking & Revocation**            | Every login/signup/OAuth session creates a row in `user_sessions` (`token_jti`, SHA-256 `refresh_token_hash`); Redis `sess:revoked:<jti>` invalidates JWTs immediately on `/logout`, `/logout-all`, device revoke, or account deletion                      | `apps/api/src/services/securityService.ts`                                                    |
| **Refresh Token Rotation & Reuse Detection** | Rotating `krikbuzz_rt` (`HttpOnly`, `SameSite=Lax`, `Path=/api/auth`) preserves rotated rows with `revoked_at` set. Replaying any old refresh token triggers `SESSION_COMPROMISED`, revokes **all** sessions for that user, and logs `token_reuse_detected` | `apps/api/src/services/securityService.ts`                                                    |
| **Google OAuth 2.0**                         | Authorization Code + PKCE (`S256`) + HMAC-signed `krikbuzz_oauth` CSRF `state` cookie + timing-safe state comparison + strict `aud` & `email_verified === true` enforcement; never places JWTs in redirect query strings                                    | `apps/api/src/routes/authOauth.ts`                                                            |
| **RBAC & IDOR Protection**                   | `signup` & Google OAuth hardcode `role = 'fan'`; admin routes require `requireRole('admin')`; session/AI conversation deletions check `AND(id, userId)`                                                                                                     | `apps/api/src/auth/middleware.ts`, `apps/api/src/routes/auth.ts`, `apps/api/src/routes/ai.ts` |

---

## 2. Database Inventory & Security Controls

- **Engine:** PostgreSQL 16.6 (`postgres:16.6-alpine` locally; Render Managed Postgres in production) accessed strictly server-side via Drizzle ORM parameterized queries (`pg`).
- **Migrations:** Tracked via Drizzle SQL migrations (`apps/api/src/db/migrations/0000_friendly_longshot.sql`, `0001_faithful_dracula.sql`).
- **21 Tables:** `users`, `user_sessions`, `security_audit_logs`, `teams`, `players`, `matches`, `innings`, `player_innings_stats`, `balls`, `ball_commentary`, `innings_summaries`, `predictions`, `prediction_results`, `leaderboard_entries`, `chat_messages`, `moderation_records`, `admin_actions`, `push_subscriptions`, `outbox_events`, `ai_conversations`, `ai_messages`.
- **Integrity Constraints:** Database `CHECK` constraints (`role`, `format`, `bucket`, `outcome`), `UNIQUE` sequence/prediction constraints, and `FOR UPDATE` row locks prevent race conditions.
- **Backup & Restore Commands (Local / Self-Managed):**
  ```powershell
  # Backup PostgreSQL schema + data cleanly
  docker exec krikbuzz-postgres pg_dump -U krikbuzz krikbuzz > backup.sql

  # Verify restore into an isolated verification database
  docker exec -i krikbuzz-postgres psql -U krikbuzz -d krikbuzz_verify < backup.sql
  ```

---

## 3. Data Privacy, Logging & Incident Response

- **Data Minimization:** Only email, hashed password (nullable for OAuth), display name, role, and optional Google subject/avatar are retained. Passwords, JWTs, cookies, and refresh tokens are redacted from Fastify logs (`pino` `redact` paths).
- **User Rights Endpoints:** `GET /api/auth/export` (portable JSON export), `GET/DELETE /api/auth/sessions/:sessionId` (multi-device control), and `DELETE /api/auth/account` (self-erasure with password/confirmation).
- **Incident Response Playbook:**
  1. **Detect:** Inspect `GET /api/admin/audit-logs` for `token_reuse_detected`, `role_denied`, `login_failed` bursts, or `rate_limited`.
  2. **Contain:** Revoke compromised sessions (`POST /api/auth/logout-all` or `UPDATE user_sessions SET revoked_at = NOW()` + rotate `JWT_SECRET` in environment settings).
  3. **Eradicate & Recover:** Rotate compromised external credentials (`GEMINI_API_KEY` / `GROQ_API_KEY` / `GOOGLE_CLIENT_SECRET` / `VAPID_PRIVATE_KEY`) and re-run `npm test` + `npm run test:e2e`.
  4. **Post-Incident Review:** Document root cause and add regression assertions to `tests/security-owasp.test.ts`.

---

## 4. Remaining External Actions Before Production Launch

1. Configure real `CORS_ORIGIN`, `JWT_SECRET`, `ADMIN_PASSWORD`, `VAPID_PUBLIC_KEY`/`PRIVATE_KEY`, and managed TLS Postgres/Redis credentials in Render.
2. Supply your own free-tier `GEMINI_API_KEY` or `GROQ_API_KEY` (only if switching off `AI_PROVIDER=mock`), plus `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` if enabling Google Sign-In.
