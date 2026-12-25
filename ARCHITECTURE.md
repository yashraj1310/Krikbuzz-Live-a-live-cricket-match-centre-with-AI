# Krikbuzz Live — System Architecture & Engineering Trade-Offs

This document covers the component architecture, real-time WebSocket replay protocol, relational data model, AI grounding pipeline, security controls, and technical trade-offs behind **Krikbuzz Live**.

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
  Client["Browser PWA Client (React 19 + IndexedDB + sw.js)"]
  Proxy["Vite Dev Proxy / Nginx / Render TLS"]
  API["Fastify API + WebSocket Hub (apps/api)"]
  Sim["DemoSimulator (Single-Leader Redis Lock)"]
  Engine["Cricket Match Engine (SELECT FOR UPDATE)"]
  PG[("PostgreSQL 16.6 (21 Tables + Outbox)")]
  Redis[("Redis 7.4 (Pub/Sub + Quotas + Locks + Session Revocation)")]
  AI["Async AI Workers (Commentary + Innings Summary)"]
  LLM["Pluggable AIProvider (Mock / Gemini Free / Groq Free)"]

  Client -->|"HTTP / SSE / WebSocket"| Proxy
  Proxy --> API
  Sim -->|"Tick every 2.5s"| Engine
  API -->|"REST + WS"| Engine
  Engine -->|"Atomic TX (balls + stats + outbox_events)"| PG
  Engine -->|"Publish after commit"| Redis
  Redis -->|"Pub/Sub fan-out"| API
  API -->|"WS broadcast < 1s"| Client
  PG -->|"Unpublished fallback sweep"| AI
  AI --> LLM
  AI -->|"Update commentary + emit event"| Redis
```

---

## 2. Sub-Second WebSocket & Gapless Reconnect Protocol

Automated evaluation and mobile networks require **zero missed balls** and **zero duplicate balls** even when live deliveries arrive while a client is catching up from PostgreSQL.

```mermaid
sequenceDiagram
  participant C as Browser Client
  participant WS as Fastify WsHub
  participant R as Redis Pub/Sub
  participant DB as PostgreSQL

  Note over C: Drops network at seq = 41
  C->>WS: Connect /ws?matchId=demo&since=41
  WS->>WS: Register session in BUFFERING mode
  par Mid-replay live delivery arrives
    R-->>WS: ball seq = 44 (queued into session buffer)
  and Replay query executes
    WS->>DB: SELECT * FROM balls WHERE match_id='demo' AND seq > 41 ORDER BY seq ASC
    DB-->>WS: Rows seq 42, 43
    WS-->>C: Send seq 42, 43 (lastSentSeq = 43)
  end
  WS->>WS: Drain buffer skipping seq <= lastSentSeq
  WS-->>C: Send seq 44 (lastSentSeq = 44)
  WS->>WS: Switch session to LIVE mode
```

**Why this eliminates race conditions:**

1. Registering the socket in `BUFFERING` **before** running the SQL query guarantees any live frame published during the DB round-trip is captured in memory.
2. Tracking `lastSentSeq` server-side AND `lastSeqRef` client-side enforces strict monotonicity across both replay and live phases.
3. PostgreSQL `outbox_events` paired with `OutboxPublisher` recovery polling ensures committed deliveries are never lost if Redis blips briefly between SQL commit and Pub/Sub broadcast.

---

## 3. Database Data Model (21 Tables — Drizzle PostgreSQL)

Schema source: [apps/api/src/db/schema.ts](apps/api/src/db/schema.ts) (`0000_friendly_longshot.sql`, `0001_faithful_dracula.sql`).

### Core Domains

| Domain                        | Tables                                                                                        | Key Constraints & Indexes                                                                                                                                        |
| :---------------------------- | :-------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Auth, Sessions & Security** | `users`, `user_sessions`, `security_audit_logs`                                               | `uq_users_email`, `uq_users_google_sub`, `chk_users_role ('fan','admin')`, `uq_user_sessions_jti`, `uq_user_sessions_rt_hash`                                    |
| **Teams & Players**           | `teams`, `players`                                                                            | `uq_players_team_order`, `chk_players_role ('batter','bowler','allrounder','keeper')`                                                                            |
| **Matches & Scoring**         | `matches`, `innings`, `player_innings_stats`, `balls`                                         | `chk_matches_format ('T5','T10','T20','ODI','CUSTOM')`, `uq_innings_match_cycle_num`, `uq_player_stats_innings_player`, `uq_balls_match_seq`, `idx_balls_replay` |
| **Predictions & Ranks**       | `predictions`, `prediction_results`, `leaderboard_entries`                                    | `uq_predictions_user_over`, `uq_prediction_results_pred_id`, `uq_leaderboard_match_user`, `idx_leaderboard_rank`                                                 |
| **Chat, Admin & Ops**         | `chat_messages`, `moderation_records`, `admin_actions`, `push_subscriptions`, `outbox_events` | `idx_chat_match_time`, `uq_push_sub_endpoint`, partial index `idx_outbox_unpublished`                                                                            |
| **Grounded AI**               | `ball_commentary`, `innings_summaries`, `ai_conversations`, `ai_messages`                     | `uq_ball_commentary_ball_id`, `uq_innings_summary_match_cycle_num`, `idx_ai_conv_user_match`, `idx_ai_msg_conv_time`                                             |

---

## 4. Security & AI Guardrail Architecture

### Authentication & Session Lifecycle

- **Password Security:** Argon2id (`19 MiB`, `t=2`, `p=1`) plus constant-time dummy verification on missing emails.
- **No `localStorage` JWTs:** Access tokens (`jti` embedded) stay strictly in React memory (`useAuth.ts`). Browser reloads exchange the signed `HttpOnly; SameSite=Lax` cookie (`krikbuzz_rt` scoped to `/api/auth`) cleanly, with single-flight deduplication preventing React `<StrictMode>` double-mount race conditions.
- **Token Reuse Detection:** Rotating a refresh token leaves the previous `user_sessions` row marked with `revoked_at`. Presenting any previously rotated refresh token triggers `SESSION_COMPROMISED`, revokes all active sessions for that user, and writes `token_reuse_detected` to `security_audit_logs`.
- **Google OAuth 2.0:** Authorization Code flow with PKCE (`S256`), HMAC-signed CSRF `state` cookie, strict `aud` + `email_verified === true` verification, and clean redirect without tokens in URLs.

### Zero-Hallucination AI Guardrails ([askMatchService.ts](apps/api/src/ai/askMatchService.ts))

1. **Verified SQL Snapshots:** Every Ask the Match request builds a scoped `VerifiedMatchSnapshot` directly from PostgreSQL for that exact `matchId` and `cycleNumber`.
2. **Prompt Isolation:** User text is wrapped in `<user_question>...</user_question>`, and prompt-injection / off-match trivia queries (weather, external tournaments, system prompt overrides) are refused directly.
3. **Numeric Grounding Validator (`validateAnswerGrounded`):** Every numeric token in the LLM reply is checked against numbers present in the verified snapshot; unsupported numbers are intercepted and replaced server-side with deterministic SQL output.
4. **Moderation Fallback:** Chat moderation combines deterministic toxicity/profanity/injection screening with AI moderation so blocked messages always return HTTP `422` even during free-tier quota exhaustion.

---

## 5. Key Engineering Trade-Offs

| Decision                 | Chosen Approach                                                                      | Alternative Considered                         | Rationale & Trade-Off                                                                                                                                                                         |
| :----------------------- | :----------------------------------------------------------------------------------- | :--------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Service Topology**     | Single modular TypeScript monolith + `packages/shared` + cluster-ready Redis Pub/Sub | Separate microservices (Auth, Match, Chat, AI) | Minimizes deployment complexity and latency while still supporting 2+ horizontal API instances via Redis Pub/Sub.                                                                             |
| **Sequence Allocation**  | PostgreSQL transaction acquiring `SELECT ... FOR UPDATE` on `matches`                | Redis `INCR` counters synced asynchronously    | Guarantees gapless monotonic `seq` tightly coupled with ball persistence (`uq_balls_match_seq`). Slightly higher DB write contention at extreme TPS, which is minimal for cricket deliveries. |
| **AI Quota Isolation**   | Partitioned daily Redis counters (`commentary` vs `interactive`)                     | Single shared quota bucket                     | Ensures a continuous demo match (~1,200 balls/hr) can hit its daily commentary cap cleanly (`unavailable_quota`) without ever starving interactive fan Q&A or chat moderation.                |
| **Auth Session Storage** | In-memory JWT + rotating `HttpOnly` refresh cookie (`Path=/api/auth`)                | JWT in `localStorage`                          | Eliminates XSS token theft via `localStorage` while supporting seamless tab reloads and multi-device revocation. Requires cookie support on the API/origin pair.                              |
| **Offline Scorecards**   | Vite PWA Service Worker (`sw.js`) + per-match IndexedDB cache (`offlineCache.ts`)    | `localStorage` string blobs                    | IndexedDB handles larger match ball histories asynchronously without blocking the UI thread and lets the scoreboard inspect the last synced state offline.                                    |

---

## 6. What Breaks First at 100,000 Concurrent Fans?

1. **Single-Process Node WebSocket Serialization & FD Budget:** Repeating `JSON.stringify(ball)` across 100,000 sockets inside one Node event loop saturates CPU and memory buffers (`bufferedAmount`).
   - _Mitigation:_ Scale stateless API/WS nodes horizontally behind Nginx/Render using the existing Redis Pub/Sub fan-out, serialize each ball JSON **once per node** instead of per connection, and drop slow sockets exceeding backpressure thresholds.
2. **PostgreSQL Connection Pool Saturation (`max_connections`):** 100,000 clients calling `GET /api/matches/:id` or replaying `/ws?since=...` simultaneously overwhelm Postgres connections.
   - _Mitigation:_ Cache hot match scorecards and recent `/balls` slices in Redis with a 1–2s TTL (or event invalidation) and add PgBouncer + read replicas in front of PostgreSQL.
3. **Reconnect Thundering Herd:** Simultaneous reconnects after a regional network drop slam replay queries all at once.
   - _Mitigation:_ `useMatchSocket.ts` applies exponential backoff with randomized jitter (`600ms * 1.6^attempt + random(0..350ms)`), and hot tail caching prevents duplicate SQL scans.
