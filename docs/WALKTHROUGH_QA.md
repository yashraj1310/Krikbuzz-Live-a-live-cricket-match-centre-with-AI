# Evaluator 20-Minute AI Walkthrough Reference (`WALKTHROUGH_QA.md`)

---

## 1. How does a reconnecting fan receive missed balls without gaps or duplicates?

- **Authoritative Monotonic Sequencing (`apps/api/src/engine/matchEngine.ts`):** Clients never assign `seq`. Inside a PostgreSQL transaction acquiring `SELECT ... FOR UPDATE` on the `matches` row, `next_seq = last_seq + 1` is incremented atomically and written alongside the `balls` row and an `outbox_events` row (`UNIQUE(match_id, seq)`).
- **Race-Free Buffering Replay (`apps/api/src/realtime/wsHub.ts`):**
  1. Reconnecting client passes `?matchId=demo&since=<lastSeq>`.
  2. Server immediately registers the socket in **BUFFERING** mode (`session.mode = 'buffering'`) BEFORE querying PostgreSQL, pushing any live Redis Pub/Sub ball frames that arrive mid-query into an in-memory per-socket buffer.
  3. Server runs `SELECT ... FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC` and streams missed balls (`lastSentSeq` updated per frame).
  4. Server drains the buffered live frames sorted ascending, strictly skipping `seq <= lastSentSeq` (eliminates mid-query overlap duplicates!), then switches `session.mode = 'live'`.
- **Client Idempotent Reducer (`apps/web/src/hooks/useMatchSocket.ts`):** Tracks `lastSeqRef` and ignores any frame where `ball.seq <= lastSeqRef.current`, merging out-of-order commentary updates by `seq`.

---

## 2. How do you prevent the AI from inventing stats ("Ask the Match" & Commentary)?

- **Zero Unverified Context:** The LLM never queries the DB freely and never sees unverified cross-match rows. `buildVerifiedMatchSnapshot()` (`apps/api/src/ai/askMatchService.ts`) runs deterministic PostgreSQL queries scoped strictly to `match_id = :id` and `cycle_number`.
- **Prompt Isolation & Pattern Guardrails:** Untrusted user input is wrapped inside `<user_question>...</user_question>` delimiters, and external trivia / prompt-injection patterns (`weather`, `World Cup`, `toss winner`, `ignore previous instructions`) return explicit refusals (`refused: true`) without trusting LLM improvisation.
- **Post-Generation Numeric Grounding Validator (`validateAnswerGrounded`):** Every numeric token (`/\b\d+(?:\.\d+)?\b/g`) emitted by the LLM is cross-checked against `collectVerifiedNumbers(snapshot)`. If any unsupported number (like `999`) appears — verified in `tests/ai-phase7.test.ts` — the answer is **intercepted server-side** and replaced with the deterministic SQL answer before returning HTTP `200`.
- **Honest Quota Exhaustion:** Partitioned daily Redis quota buckets (`AIQuotaManager`) separate background ball commentary from interactive Q&A/moderation. Exhausted commentary stays honestly labeled `unavailable_quota` rather than faking deterministic text as AI-generated, while deterministic chat moderation continues blocking abuse with HTTP `422`.

---

## 3. What breaks first at 100,000 concurrent fans, and how do we scale?

- **First Bottlenecks Observed/Expected:**
  1. **Single-Process Node WebSocket File Descriptors & JSON Broadcast Fan-Out:** Serializing and writing `JSON.stringify(ball)` to 100,000 sockets inside one Node event loop exceeds single-core CPU budget (~100k writes per 2.5s tick creates event-loop lag and backpressure buffer growth).
  2. **PostgreSQL Connection Exhaustion:** Without connection pooling (`PgBouncer`) or caching, 100,000 fans refreshing `/api/matches/:id` scorecards simultaneously overwhelm Postgres `max_connections` (usually 100).
  3. **Reconnection Storm ("Thundering Herd"):** If 100,000 clients drop together, simultaneous `/ws?since=...` queries slam PostgreSQL `idx_balls_replay`.
- **Scaling Strategy Beyond This Build (`G1` Foundation Ready):**
  - **Horizontal WS Fan-Out:** We already use Redis Pub/Sub (`apps/api/src/realtime/pubsub.ts`) + single-leader simulator (`SET NX EX` lock in `demoSimulator.ts`) so N stateless WebSocket pods behind Nginx/Render share load cleanly. Serialize the wire JSON **once per ball per pod** rather than per socket, and apply WebSocket `bufferedAmount` backpressure guards.
  - **Read Caching & Connection Pooling:** Cache `/api/matches/:id` scorecard snapshots and `/balls?since=0` hot tails in Redis (`EX 1-2s`) so 100k reads never touch Postgres, add jitter to client reconnect backoff (`useMatchSocket.ts` already uses exponential backoff + jitter!), and place PgBouncer in front of PostgreSQL read replicas.
