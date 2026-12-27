# Krikbuzz Live — Architecture & Walkthrough Guide

## System Overview

```text
Mobile / Desktop PWA (React 19 + Vite + Tailwind + Workbox SW)
   │  REST (Authorization: Bearer)         │  WebSocket (/ws?matchId=&since=)
   ▼                                       ▼
Express HTTP Server (server.js) ──── MatchWebSocketHub (ws)
   │                                       │
   ├── Auth & RBAC (scrypt + HMAC-JWT)     ├── PubSubAdapter (InMemory / Redis RESP2)
   ├── Pure Cricket Scoring Engine         └── Reconnect Replay Queue (seq-ordered)
   ├── Sliding-Window Rate Limiter (5/10s)
   ├── Persistent Store (atomic JSON WAL)
   ├── Always-Live Ball Simulator (2.6s, T20 4.0-ov cap)
   └── Server-Side Gemini AI (gemini-helium)
         ├── Async ball commentary (non-blocking)
         ├── Chat moderation (HTTP 422)
         ├── Strictly grounded "Ask the Match"
         └── 3-highlight Innings Summary
```

## 1. How a Reconnecting Fan Gets Missed Balls

1. Every delivery persisted for match `demo` (`IND vs AUS`) receives a strictly increasing integer `seq` (`1, 2, 3, ...`). Sequence counters never reset even when the always-live `demo` match loops to a new cycle, preventing sequence collisions.
2. The browser client tracks `lastSeqRef.current` in memory for every `ball` message received and ignores stale score updates (`incoming.seq < prev.lastSeq`) so replayed balls never regress the live scoreboard.
3. On reconnect, the client opens `WS /ws?matchId=demo&since=<lastSeq>`.
4. On the server (`server/wsHub.ts`):
   - The socket is registered in the match room **immediately** with `replaying = true`.
   - Any live delivery arriving during replay is pushed into the client's `pendingQueue` instead of bypassing the replay.
   - The server queries `store.getBallsSince(matchId, since)` sorted ascending by `seq`, computes the **exact score snapshot at each ball's `seq`** via `computeScoreAtSeq()`, and sends every missed ball with `replayed: true` so its `score.overs` and `commentary` always match.
   - It then drains `pendingQueue`, skipping any `seq <= lastSentSeq` (idempotent deduplication).
   - Finally `replaying = false` is set and normal sub-second streaming resumes.

## 2. How We Stop the AI From Inventing Stats

1. The LLM **never** reads raw free-form chat history or relies on pre-training knowledge for match stats.
2. Before calling Gemini in `POST /api/matches/:id/ask`, `buildGroundedMatchFacts()` in `server/cricketEngine.ts` computes an authoritative, exact JSON snapshot (`MATCH_FACTS`) directly from the stored ball-by-ball array: runs, wickets, overs, run rate, extras, fall of wickets, batter strike rates, bowler economy rates, top scorer, top wicket-taker, and highest-scoring over.
3. `gemini-helium` receives `MATCH_FACTS` with a strict system instruction and JSON schema requiring `{ answer, refused, sources }`.
4. Out-of-scope queries (weather, stadium capacity, career history, future fixtures, betting odds) trigger `refused: true` with an explicit explanation of what data is absent from the match feed.
5. Ball commentary follows the same data-only contract and executes **asynchronously** after WebSocket fan-out so AI latency can never delay live scores.

## 3. What Breaks First at 100,000 Concurrent Fans

In this single-node competition build, the bottlenecks in order would be:

1. **Single-process WebSocket fan-out & memory**: 100k open sockets on one Node process saturates file descriptors, TLS memory (~3–5 GB), and the event loop during `JSON.stringify` + broadcast loops.
   - **Fix**: Run a stateless fleet of WS gateway pods behind an L7 load balancer, share match events over Redis Pub/Sub (the `PubSubAdapter` interface in `server/pubsub.ts` already supports `REDIS_URL`), and serialize each ball payload **once** per broadcast before writing to sockets.
2. **File-backed atomic JSON persistence**: Rewriting a single JSON snapshot on every ball doesn't survive multi-instance writes or high write concurrency (chat/predictions).
   - **Fix**: Move users, balls, predictions, and chat to PostgreSQL (unique constraint on `(match_id, innings, over, user_id)` for predictions, composite index on `(match_id, seq)` for fast replay), keeping hot ball replay buffers in Redis Streams (`XREAD`).
3. **Leaderboard & Scorecard recomputation**: Scanning the full balls array or prediction array on every request scales poorly.
   - **Fix**: Maintain incremental match snapshots in Redis, compute leaderboard rankings with Redis Sorted Sets (`ZINCRBY`), and serve public read endpoints (`GET /api/matches/:id/scorecard`) with short 1s CDN/edge micro-caching.
4. **LLM rate limits & latency**: Calling Gemini synchronously per chat message or question at 100k viewers would hit upstream quotas.
   - **Fix**: Generate ball commentary **once** per delivery (already done—1 call per 2.6s regardless of viewer count), cache popular "Ask the match" answers keyed by `(matchId, normalizedQuestion, lastSeq)`, and run fast local toxicity pre-filters before escalating ambiguous chat messages to Gemini.
