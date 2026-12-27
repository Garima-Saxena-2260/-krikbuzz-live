import { WebSocket, WebSocketServer } from "ws";
import { store } from "./store.js";
import { computeScoreAtSeq } from "./cricketEngine.js";
class MatchWebSocketHub {
  wss;
  rooms = /* @__PURE__ */ new Map();
  heartbeatTimer;
  pubsub;
  subscribedChannels = /* @__PURE__ */ new Set();
  constructor(server, pubsub) {
    this.pubsub = pubsub;
    this.wss = new WebSocketServer({
      server,
      path: "/ws",
      maxPayload: 64 * 1024
    });
    this.wss.on("connection", (ws, req) => this.handleConnection(ws, req));
    this.heartbeatTimer = setInterval(() => {
      for (const room of this.rooms.values()) {
        for (const client of room) {
          if (!client.isAlive) {
            client.ws.terminate();
            room.delete(client);
            continue;
          }
          client.isAlive = false;
          client.ws.ping();
        }
      }
    }, 25e3);
  }
  async ensureRoomSubscribed(matchId) {
    const channel = `krikbuzz:match:${matchId}`;
    if (this.subscribedChannels.has(channel)) return;
    this.subscribedChannels.add(channel);
    await this.pubsub.subscribe(channel, (_ch, raw) => {
      this.deliverToLocalRoom(matchId, raw);
    });
  }
  formatBallPayload(ball, score, replayed) {
    return {
      type: "ball",
      seq: ball.seq,
      matchId: ball.matchId,
      replayed,
      // Top-level convenience fields for contract consumers
      innings: ball.innings,
      over: ball.over,
      ballInOver: ball.ballInOver,
      displayOver: ball.displayOver,
      batsman: ball.batsman,
      bowler: ball.bowler,
      outcome: ball.outcome,
      runs: score.runs,
      wickets: score.wickets,
      overs: score.overs,
      runRate: score.runRate,
      runsOffBat: ball.runsOffBat,
      extraType: ball.extraType,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      commentary: ball.commentary,
      timestamp: ball.timestamp,
      // Full structured objects
      ball,
      score
    };
  }
  handleConnection(ws, req) {
    const url = new URL(req.url || "/ws", `http://${req.headers.host || "localhost"}`);
    const matchId = (url.searchParams.get("matchId") || "demo").trim();
    const sinceParam = url.searchParams.get("since");
    const sinceSeq = sinceParam !== null && sinceParam !== "" && Number.isFinite(Number(sinceParam)) ? Math.max(0, Math.floor(Number(sinceParam))) : 0;
    const match = store.getMatch(matchId);
    if (!match) {
      ws.send(JSON.stringify({ type: "error", error: `Match "${matchId}" not found` }));
      ws.close(1008, "Unknown matchId");
      return;
    }
    const client = {
      ws,
      matchId,
      replaying: true,
      lastSentSeq: sinceSeq,
      pendingQueue: [],
      isAlive: true
    };
    let room = this.rooms.get(matchId);
    if (!room) {
      room = /* @__PURE__ */ new Set();
      this.rooms.set(matchId, room);
    }
    room.add(client);
    void this.ensureRoomSubscribed(matchId);
    ws.on("pong", () => {
      client.isAlive = true;
    });
    ws.on("close", () => {
      room?.delete(client);
      this.broadcastPresence(matchId);
    });
    ws.on("error", () => {
      room?.delete(client);
    });
    ws.on("message", (data) => {
      try {
        const msg = JSON.parse(data.toString("utf8"));
        if (msg.type === "ping") {
          this.safeSend(ws, JSON.stringify({ type: "pong", ts: Date.now() }));
        } else if (msg.type === "sync" && typeof msg.since === "number") {
          const allBalls = store.getBalls(matchId);
          const missed = store.getBallsSince(matchId, Math.max(0, Math.floor(msg.since)));
          for (const b of missed) {
            const ballScore = computeScoreAtSeq(match, allBalls, b);
            this.safeSend(
              ws,
              JSON.stringify(this.formatBallPayload(b, ballScore, true))
            );
          }
        }
      } catch {
      }
    });
    const summary = store.buildMatchSummary(match, room.size);
    this.safeSend(
      ws,
      JSON.stringify({
        type: "init",
        matchId,
        since: sinceSeq,
        lastSeq: match.lastSeq,
        match: summary,
        connected: room.size,
        serverTime: Date.now(),
        pubsubMode: this.pubsub.mode
      })
    );
    if (sinceParam !== null && sinceParam !== "") {
      const allBalls = store.getBalls(matchId);
      const missed = store.getBallsSince(matchId, sinceSeq);
      for (const b of missed) {
        if (b.seq <= client.lastSentSeq) continue;
        const ballScore = computeScoreAtSeq(match, allBalls, b);
        this.safeSend(
          ws,
          JSON.stringify(this.formatBallPayload(b, ballScore, true))
        );
        client.lastSentSeq = b.seq;
      }
    } else {
      client.lastSentSeq = match.lastSeq;
    }
    client.pendingQueue.sort((a, b) => a.seq - b.seq);
    for (const item of client.pendingQueue) {
      if (item.seq === 0 || item.seq > client.lastSentSeq) {
        this.safeSend(ws, item.raw);
        if (item.seq > 0) client.lastSentSeq = item.seq;
      }
    }
    client.pendingQueue = [];
    client.replaying = false;
    this.broadcastPresence(matchId);
  }
  safeSend(ws, raw) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(raw);
      } catch {
      }
    }
  }
  deliverToLocalRoom(matchId, raw) {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;
    let parsedSeq = 0;
    try {
      const parsed = JSON.parse(raw);
      if (parsed.type === "ball" && typeof parsed.seq === "number") {
        parsedSeq = parsed.seq;
      }
    } catch {
      parsedSeq = 0;
    }
    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        room.delete(client);
        continue;
      }
      if (client.replaying) {
        client.pendingQueue.push({ seq: parsedSeq, raw });
      } else {
        if (parsedSeq > 0 && parsedSeq <= client.lastSentSeq) continue;
        this.safeSend(client.ws, raw);
        if (parsedSeq > 0) client.lastSentSeq = parsedSeq;
      }
    }
  }
  getViewerCount(matchId) {
    return this.rooms.get(matchId)?.size || 0;
  }
  broadcastBall(ball, score) {
    const raw = JSON.stringify(this.formatBallPayload(ball, score, false));
    void this.pubsub.publish(`krikbuzz:match:${ball.matchId}`, raw);
  }
  broadcastEvent(matchId, payload) {
    const raw = JSON.stringify(payload);
    void this.pubsub.publish(`krikbuzz:match:${matchId}`, raw);
  }
  broadcastPresence(matchId) {
    const count = this.getViewerCount(matchId);
    this.broadcastEvent(matchId, {
      type: "presence",
      matchId,
      activeViewers: count
    });
  }
  close() {
    clearInterval(this.heartbeatTimer);
    this.wss.close();
  }
}
export {
  MatchWebSocketHub
};
