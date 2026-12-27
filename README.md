# Krikbuzz Live

A real-time, mobile-first cricket match centre with sub-second WebSocket fan-out, ordered reconnect replay, over predictions with live leaderboard, moderated fan chat, grounded AI commentary and Q&A, offline PWA scorecard support, and wicket push notifications.

## Features

- **Live Scoreboard & Ball-by-Ball Feed**: Every delivery is stored with a strictly monotonic integer sequence (`seq`), driving a single source of truth for batting team (`India (IND)` / `Australia (AUS)`), dynamic Blue/Yellow jersey colors on the Live Ground SVG, runs, wickets (capped at `10`), T20 max 4.0-over bowler limits across 5+ bowlers, legal-ball overs (`isLegal === true`, excluding wides/no-balls), and CRR/RRR to 2 decimal places.
- **Realtime WebSocket Hub + Reconnect Replay**: Native `ws` hub at `/ws?matchId=demo&since=<seq>`. Reconnecting clients receive every missed delivery in strictly ascending `seq` order—each paired with its exact historical score snapshot at that `seq`—before queued live events are flushed (zero gaps, zero duplicates). Status badge shows `LIVE`, `Reconnecting...`, or `Offline Cached`.
- **Always-Live Demo Simulator (`Auto Demo: On` by default)**: Match `demo` (IND vs AUS) automatically delivers one ball every ~2.6 seconds on server start and loops continuously across innings and match cycles with zero manual clicks required.
- **Role-Based Auth**: Email/password signup and login with `scrypt` password hashing and HMAC-SHA256 signed JWT Bearer tokens returning `{ id, name, email, role, points }`. Public signup assigns `fan`; `POST /api/matches/:id/simulate` strictly enforces `admin`.
- **Predictions & Live Leaderboard**: Predict `0-5`, `6-10`, or `11+` runs before an over starts. Automatically locks as soon as any ball (including wides/no-balls) is bowled in that over, blocks double predictions, scores automatically after 6 legal balls (`+10` exact, `+3` adjacent), and broadcasts leaderboard updates live.
- **Moderated Fan Chat**: Real-time WebSocket chat room enforcing a sliding-window rate limit (**5 messages / 10s**, HTTP `429`) and AI/rule toxicity moderation blocking abuse (**HTTP `422`**).
- **Grounded AI Commentary, Q&A & Innings Summaries**:
  - One-line AI commentary generated asynchronously per ball (never blocking live WebSocket fan-out) using verbatim scorelines from the exact ball snapshot.
  - **Ask the Match** (text + Web Speech API voice input + read-aloud) grounded strictly in computed `MATCH_FACTS` JSON, citing sources and politely refusing out-of-scope queries.
  - **AI Innings Summary** with 3 verified highlights emitted when an innings concludes.
- **PWA & Bonus Features**: Installable Progressive Web App with offline `localStorage` scorecard caching, connectivity status notice, live notification drawer for wickets/predictions/innings, and voice Q&A.

## Required API Contract

| Method | Endpoint | Auth | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | `{ email, password, name }` → `{ token, user: { id, name, email, role, points } }` |
| `POST` | `/api/auth/login` | Public | `{ email, password }` → `{ token, user: { id, name, email, role, points } }` |
| `GET` | `/api/matches` | Public | Active matches with live computed scores |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | All balls with `seq > since` in ascending order |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public | Replays missed balls in order, then streams live `{ type: "ball", seq, ... }` |
| `POST` | `/api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked fan scores (`10` exact / `3` adjacent) |
| `POST` | `/api/matches/:id/chat` | Bearer | `{ text }` — HTTP `429` rate limit, HTTP `422` AI moderation |
| `POST` | `/api/matches/:id/ask` | Public | `{ question }` → `{ answer, refused, sources }` |
| `POST` | `/api/matches/:id/simulate` | Admin | Inject balls, pause/resume, complete over, end innings, reset cycle |

## Local Development

```bash
npm install
npm run dev
```

Run tests:

```bash
npm test
npm run lint
npm run build
```

## Environment Variables

See `.env.example`:
- `GEMINI_API_KEY` — Gemini API key (server-side only).
- `SESSION_SECRET` — Optional HMAC signing secret for Bearer tokens.
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — Optional bootstrap admin credentials. If unset, the first-run Sign In modal exposes a one-time **Admin setup** tab that locks permanently once claimed.
- `REDIS_URL` — Optional Redis URL (`redis://host:6379`) enabling multi-instance WebSocket fan-out via the built-in RESP2 pub/sub adapter.
- `VITE_API_URL` / `VITE_WS_URL` — Optional API and WebSocket origins for split-origin deployments (defaults to same-origin when unset).
