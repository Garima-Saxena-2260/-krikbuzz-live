import "dotenv/config";
import express from "express";
import http from "http";
import path from "path";
import fs from "fs";
import { store } from "./server/store.js";
import {
  extractBearerUser,
  isValidEmail,
  requireAdmin,
  requireAuth,
  signToken,
  toPublicUser,
  verifyPassword
} from "./server/auth.js";
import {
  buildGroundedMatchFacts,
  computeScorecard,
  PREDICTION_BUCKETS
} from "./server/cricketEngine.js";
import { answerMatchQuestion, moderateChatMessage } from "./server/ai.js";
import { createPubSub } from "./server/pubsub.js";
import { MatchWebSocketHub } from "./server/wsHub.js";
import { BallSimulator } from "./server/simulator.js";
import { SlidingWindowRateLimiter } from "./server/rateLimit.js";
import { getMongoStatus, initMongoConnection } from "./server/mongo.js";
const PORT = Number(process.env.PORT || 3e3);
const isProduction = process.env.NODE_ENV === "production";
async function bootstrap() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "128kb" }));
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  const server = http.createServer(app);
  const pubsub = createPubSub();
  const wsHub = new MatchWebSocketHub(server, pubsub);
  const simulator = new BallSimulator(wsHub);
  const chatRateLimiter = new SlidingWindowRateLimiter(5, 1e4);
  const askRateLimiter = new SlidingWindowRateLimiter(12, 3e4);
  await initMongoConnection();
  simulator.startAll();
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      uptime: Math.floor(process.uptime()),
      pubsub: pubsub.mode,
      storage: getMongoStatus()
    });
  });
  app.get("/api/auth/status", (_req, res) => {
    res.json({
      hasAdmin: store.hasAdmin(),
      adminClaimOpen: store.isAdminClaimOpen()
    });
  });
  app.post("/api/auth/signup", (req, res) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!isValidEmail(email)) {
      res.status(400).json({ error: "Please enter a valid email address." });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: "Password must be at least 6 characters." });
      return;
    }
    if (name.length < 2 || name.length > 50) {
      res.status(400).json({ error: "Name must be between 2 and 50 characters." });
      return;
    }
    if (store.findUserByEmail(email)) {
      res.status(409).json({ error: "An account with this email already exists." });
      return;
    }
    const user = store.createUser(email, name, password, "fan");
    const token = signToken(user);
    res.status(201).json({
      token,
      user: toPublicUser(user, store.getUserPoints(user.id))
    });
  });
  app.post("/api/auth/claim-admin", (req, res) => {
    if (!store.isAdminClaimOpen()) {
      res.status(403).json({ error: "Admin account has already been configured." });
      return;
    }
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "Match Admin";
    if (!isValidEmail(email)) {
      res.status(400).json({ error: "Please enter a valid admin email address." });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: "Admin password must be at least 8 characters." });
      return;
    }
    if (store.findUserByEmail(email)) {
      res.status(409).json({ error: "This email is already registered." });
      return;
    }
    const admin = store.createUser(email, name || "Match Admin", password, "admin");
    const token = signToken(admin);
    res.status(201).json({
      token,
      user: toPublicUser(admin, store.getUserPoints(admin.id))
    });
  });
  app.post("/api/auth/login", (req, res) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!email || !password) {
      res.status(400).json({ error: "Email and password are required." });
      return;
    }
    const user = store.findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }
    const token = signToken(user);
    res.json({
      token,
      user: toPublicUser(user, store.getUserPoints(user.id))
    });
  });
  app.get("/api/auth/me", requireAuth, (req, res) => {
    const user = store.findUserById(req.user.sub);
    if (!user) {
      res.status(401).json({ error: "Session expired. Please sign in again." });
      return;
    }
    res.json({ user: toPublicUser(user, store.getUserPoints(user.id)) });
  });
  app.get("/api/matches", (_req, res) => {
    const matches = store.listMatches().map((m) => store.buildMatchSummary(m, wsHub.getViewerCount(m.id)));
    res.json({ matches });
  });
  app.get("/api/matches/:id", (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: "Match not found." });
      return;
    }
    const balls = store.getBalls(match.id);
    const scorecard = computeScorecard(match, balls);
    const inningsSummaries = store.getInningsSummaries(match.id);
    const leaderboard = store.getLeaderboard(match.id);
    const summary = store.buildMatchSummary(match, wsHub.getViewerCount(match.id));
    res.json({
      match: summary,
      scorecard,
      inningsSummaries,
      leaderboard
    });
  });
  app.get("/api/matches/:id/balls", (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: "Match not found." });
      return;
    }
    const sinceRaw = req.query.since;
    const since = typeof sinceRaw === "string" && sinceRaw.trim() !== "" && Number.isFinite(Number(sinceRaw)) ? Math.max(0, Math.floor(Number(sinceRaw))) : 0;
    const balls = store.getBallsSince(match.id, since);
    res.json({
      matchId: match.id,
      since,
      lastSeq: match.lastSeq,
      balls
    });
  });
  app.get("/api/matches/:id/scorecard", (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: "Match not found." });
      return;
    }
    const balls = store.getBalls(match.id);
    res.json({
      scorecard: computeScorecard(match, balls),
      inningsSummaries: store.getInningsSummaries(match.id)
    });
  });
  app.get("/api/matches/:id/predictions", (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: "Match not found." });
      return;
    }
    const user = extractBearerUser(req);
    const all = store.getPredictions(match.id);
    if (user) {
      const mine = all.filter((p) => p.userId === user.sub).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.json({ predictions: mine, totalCount: all.length });
      return;
    }
    res.json({ predictions: [], totalCount: all.length });
  });
  app.post("/api/matches/:id/predictions", requireAuth, (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: "Match not found." });
      return;
    }
    const innings = Number(req.body?.innings);
    const over = Math.floor(Number(req.body?.over));
    const bucket = String(req.body?.bucket || "").trim();
    if (innings !== 1 && innings !== 2) {
      res.status(400).json({ error: "Innings must be 1 or 2." });
      return;
    }
    if (!Number.isInteger(over) || over < 1 || over > match.totalOvers) {
      res.status(400).json({ error: `Over must be an integer between 1 and ${match.totalOvers}.` });
      return;
    }
    if (!PREDICTION_BUCKETS.includes(bucket)) {
      res.status(400).json({ error: 'Bucket must be one of: "0-5", "6-10", "11+".' });
      return;
    }
    if (match.status !== "live") {
      res.status(409).json({ error: "Predictions are locked while play is paused between innings." });
      return;
    }
    if (innings < match.currentInnings) {
      res.status(409).json({ error: "That innings has already finished." });
      return;
    }
    if (innings === match.currentInnings) {
      const inningsBalls = store.getBalls(match.id).filter((b) => b.innings === innings);
      const legalInInnings = inningsBalls.filter((b) => b.isLegal).length;
      const maxStartedOver = inningsBalls.length === 0 ? 0 : Math.max(...inningsBalls.map((b) => b.over));
      const lockedUpTo = Math.max(
        maxStartedOver,
        legalInInnings === 0 ? 0 : Math.floor(legalInInnings / 6) + 1
      );
      if (over <= lockedUpTo) {
        res.status(409).json({
          error: `Predictions for Over ${over} are locked because the over has already started.`,
          lockedUpTo
        });
        return;
      }
    }
    const existingPending = store.getUserPredictionForOver(match.id, innings, over, req.user.sub);
    if (existingPending) {
      res.status(409).json({
        error: `You already submitted a prediction (${existingPending.bucket}) for Innings ${innings}, Over ${over}.`
      });
      return;
    }
    const prediction = store.createPrediction(
      match.id,
      innings,
      over,
      req.user.sub,
      req.user.name,
      bucket
    );
    wsHub.broadcastEvent(match.id, {
      type: "leaderboard_update",
      matchId: match.id,
      leaderboard: store.getLeaderboard(match.id)
    });
    res.status(201).json({ prediction });
  });
  app.get("/api/matches/:id/leaderboard", (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: "Match not found." });
      return;
    }
    res.json({
      matchId: match.id,
      leaderboard: store.getLeaderboard(match.id)
    });
  });
  app.get("/api/matches/:id/chat", (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: "Match not found." });
      return;
    }
    res.json({ messages: store.getChat(match.id, 80) });
  });
  app.post("/api/matches/:id/chat", requireAuth, async (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: "Match not found." });
      return;
    }
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text) {
      res.status(400).json({ error: "Message text cannot be empty." });
      return;
    }
    if (text.length > 280) {
      res.status(400).json({ error: "Message must be 280 characters or fewer." });
      return;
    }
    const rate = chatRateLimiter.check(`${match.id}:${req.user.sub}`);
    if (!rate.allowed) {
      const retryAfterSec = Math.ceil(rate.retryAfterMs / 1e3);
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error: `Slow down! Max 5 messages per 10 seconds. Try again in ${retryAfterSec}s.`,
        retryAfterSec
      });
      return;
    }
    const mod = await moderateChatMessage(text);
    if (!mod.allowed) {
      res.status(422).json({
        error: mod.reason || "Message blocked by AI moderation.",
        moderated: true,
        moderatedBy: mod.moderatedBy
      });
      return;
    }
    const message = store.appendChat(match.id, req.user.sub, req.user.name, req.user.role, text);
    wsHub.broadcastEvent(match.id, {
      type: "chat",
      matchId: match.id,
      message
    });
    res.status(201).json({
      message,
      rateRemaining: rate.remaining
    });
  });
  app.post("/api/matches/:id/ask", async (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: "Match not found." });
      return;
    }
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    if (!question) {
      res.status(400).json({ error: "Please enter a question about the match." });
      return;
    }
    if (question.length > 300) {
      res.status(400).json({ error: "Question must be 300 characters or fewer." });
      return;
    }
    const callerKey = req.ip || "anon";
    const rate = askRateLimiter.check(callerKey);
    if (!rate.allowed) {
      res.status(429).json({ error: "Too many questions at once. Please wait a few seconds." });
      return;
    }
    const balls = store.getBalls(match.id);
    const summaries = store.getInningsSummaries(match.id);
    const facts = buildGroundedMatchFacts(match, balls, summaries);
    const result = await answerMatchQuestion(question, facts);
    res.json({
      question,
      answer: result.answer,
      refused: result.refused,
      sources: result.sources,
      mode: result.mode,
      groundedAtSeq: match.lastSeq
    });
  });
  app.post("/api/matches/:id/simulate", requireAdmin, (req, res) => {
    const match = store.getMatch(req.params.id);
    if (!match) {
      res.status(404).json({ error: "Match not found." });
      return;
    }
    const action = typeof req.body?.action === "string" ? req.body.action.trim() : "ball";
    if (action === "pause") {
      match.simulatorPaused = true;
      simulator.clearTimer(match.id);
      store.updateMatch(match);
      wsHub.broadcastEvent(match.id, {
        type: "match_update",
        matchId: match.id,
        match: store.buildMatchSummary(match, wsHub.getViewerCount(match.id))
      });
      res.json({ ok: true, action: "pause", match: store.buildMatchSummary(match, wsHub.getViewerCount(match.id)) });
      return;
    }
    if (action === "resume") {
      match.simulatorPaused = false;
      store.updateMatch(match);
      simulator.scheduleNext(match.id);
      wsHub.broadcastEvent(match.id, {
        type: "match_update",
        matchId: match.id,
        match: store.buildMatchSummary(match, wsHub.getViewerCount(match.id))
      });
      res.json({ ok: true, action: "resume", match: store.buildMatchSummary(match, wsHub.getViewerCount(match.id)) });
      return;
    }
    if (action === "complete_over") {
      simulator.forceCompleteOver(match.id);
      res.json({ ok: true, action: "complete_over", match: store.buildMatchSummary(match, wsHub.getViewerCount(match.id)) });
      return;
    }
    if (action === "end_innings") {
      simulator.forceEndInnings(match.id);
      res.json({ ok: true, action: "end_innings", match: store.buildMatchSummary(match, wsHub.getViewerCount(match.id)) });
      return;
    }
    if (action === "reset") {
      simulator.resetMatchCycle(match);
      if (!match.simulatorPaused) simulator.scheduleNext(match.id);
      res.json({ ok: true, action: "reset", match: store.buildMatchSummary(match, wsHub.getViewerCount(match.id)) });
      return;
    }
    const custom = {};
    if (req.body?.outcome) custom.outcome = String(req.body.outcome);
    if (req.body?.runsOffBat !== void 0) custom.runsOffBat = Number(req.body.runsOffBat);
    if (req.body?.runs !== void 0) custom.runsOffBat = Number(req.body.runs);
    if (req.body?.extraType) custom.extraType = req.body.extraType;
    if (req.body?.isWicket !== void 0) custom.isWicket = Boolean(req.body.isWicket);
    if (req.body?.wicketType) custom.wicketType = String(req.body.wicketType);
    const result = simulator.deliverBall(match.id, custom);
    if (!result) {
      res.status(409).json({ error: "Could not deliver ball right now." });
      return;
    }
    res.status(201).json({
      ok: true,
      ball: result.ball,
      score: result.score
    });
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== "true"
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Krikbuzz Live server running on http://0.0.0.0:${PORT}`);
    console.log(`WebSocket hub ready at ws://0.0.0.0:${PORT}/ws?matchId=demo`);
  });
  const shutdown = async () => {
    simulator.stopAll();
    wsHub.close();
    await pubsub.close();
    await store.flushPersist();
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
}
bootstrap().catch((err) => {
  console.error("Failed to start Krikbuzz Live server:", err);
  process.exit(1);
});
