import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  computeInningsScore,
  getCurrentOverNumber,
  scorePrediction
} from "./cricketEngine.js";
import { hashPassword } from "./auth.js";
const DATA_DIR = path.resolve(process.cwd(), "data");
const STORE_PATH = path.join(DATA_DIR, "krikbuzz-store.json");
const TEMP_PATH = path.join(DATA_DIR, "krikbuzz-store.json.tmp");
const TEAM_IND = {
  code: "IND",
  name: "India",
  color: "#2563EB",
  players: [
    { id: "ind-sharma", name: "R. Sharma", shortName: "R. Sharma", role: "batter" },
    { id: "ind-jaiswal", name: "Y. Jaiswal", shortName: "Y. Jaiswal", role: "batter" },
    { id: "ind-kohli", name: "V. Kohli", shortName: "V. Kohli", role: "batter" },
    { id: "ind-surya", name: "S. Yadav", shortName: "S. Yadav", role: "batter" },
    { id: "ind-pant", name: "R. Pant", shortName: "R. Pant", role: "keeper" },
    { id: "ind-hardik", name: "H. Pandya", shortName: "H. Pandya", role: "allrounder" },
    { id: "ind-jadeja", name: "R. Jadeja", shortName: "R. Jadeja", role: "allrounder" },
    { id: "ind-axar", name: "A. Patel", shortName: "A. Patel", role: "allrounder" },
    { id: "ind-kuldeep", name: "K. Yadav", shortName: "K. Yadav", role: "bowler" },
    { id: "ind-bumrah", name: "J. Bumrah", shortName: "J. Bumrah", role: "bowler" },
    { id: "ind-arshdeep", name: "A. Singh", shortName: "A. Singh", role: "bowler" }
  ]
};
const TEAM_AUS = {
  code: "AUS",
  name: "Australia",
  color: "#EAB308",
  players: [
    { id: "aus-head", name: "T. Head", shortName: "T. Head", role: "batter" },
    { id: "aus-marsh", name: "M. Marsh", shortName: "M. Marsh", role: "allrounder" },
    { id: "aus-smith", name: "S. Smith", shortName: "S. Smith", role: "batter" },
    { id: "aus-maxwell", name: "G. Maxwell", shortName: "G. Maxwell", role: "allrounder" },
    { id: "aus-stoinis", name: "M. Stoinis", shortName: "M. Stoinis", role: "allrounder" },
    { id: "aus-inglis", name: "J. Inglis", shortName: "J. Inglis", role: "keeper" },
    { id: "aus-david", name: "T. David", shortName: "T. David", role: "batter" },
    { id: "aus-cummins", name: "P. Cummins", shortName: "P. Cummins", role: "bowler" },
    { id: "aus-starc", name: "M. Starc", shortName: "M. Starc", role: "bowler" },
    { id: "aus-zampa", name: "A. Zampa", shortName: "A. Zampa", role: "bowler" },
    { id: "aus-hazlewood", name: "J. Hazlewood", shortName: "J. Hazlewood", role: "bowler" }
  ]
};
function createMatchRecord(id, title, series, venue, teamA, teamB, toss, intervalMs, simulatorPaused) {
  return {
    id,
    title,
    series,
    venue,
    format: "T20",
    totalOvers: 20,
    teamA,
    teamB,
    status: "live",
    currentInnings: 1,
    lastSeq: 0,
    cycle: 1,
    simulatorPaused,
    intervalMs,
    toss,
    resultText: null,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    strikerIndex: 0,
    nonStrikerIndex: 1,
    nextBatterIndex: 2,
    currentBowlerIndex: 8,
    // M. Starc
    previousBowlerIndex: -1
  };
}
class MatchStore {
  users = /* @__PURE__ */ new Map();
  usersByEmail = /* @__PURE__ */ new Map();
  matches = /* @__PURE__ */ new Map();
  ballsByMatch = /* @__PURE__ */ new Map();
  predictionsByMatch = /* @__PURE__ */ new Map();
  chatByMatch = /* @__PURE__ */ new Map();
  summariesByMatch = /* @__PURE__ */ new Map();
  adminClaimed = false;
  persistTimer = null;
  writing = false;
  dirty = false;
  constructor() {
    this.loadOrSeed();
    this.ensureEnvAdmin();
  }
  loadOrSeed() {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, "utf8");
        const parsed = JSON.parse(raw);
        for (const u of parsed.users || []) {
          this.users.set(u.id, u);
          this.usersByEmail.set(u.email.toLowerCase(), u);
        }
        for (const m of parsed.matches || []) {
          if (m.id !== "demo") continue;
          m.title = "IND vs AUS";
          m.teamA = TEAM_IND;
          m.teamB = TEAM_AUS;
          m.simulatorPaused = false;
          m.intervalMs = Math.min(m.intervalMs || 2600, 2600);
          const loadedBalls = parsed.ballsByMatch?.[m.id] || [];
          const legalCounts = /* @__PURE__ */ new Map();
          let hasOverLimit = false;
          for (const b of loadedBalls) {
            if (b.isLegal) {
              const key = `${b.innings}:${b.bowlerId}`;
              const next = (legalCounts.get(key) || 0) + 1;
              legalCounts.set(key, next);
              if (next > 24) {
                hasOverLimit = true;
                break;
              }
            }
          }
          if (hasOverLimit) {
            m.cycle += 1;
            m.currentInnings = 1;
            m.status = "live";
            m.resultText = null;
            m.strikerIndex = 0;
            m.nonStrikerIndex = 1;
            m.nextBatterIndex = 2;
            m.currentBowlerIndex = 8;
            m.previousBowlerIndex = -1;
            this.ballsByMatch.set(m.id, []);
            this.summariesByMatch.set(m.id, []);
          } else {
            this.ballsByMatch.set(m.id, loadedBalls);
            this.summariesByMatch.set(m.id, parsed.summariesByMatch?.[m.id] || []);
          }
          this.matches.set(m.id, m);
          this.predictionsByMatch.set(m.id, parsed.predictionsByMatch?.[m.id] || []);
          this.chatByMatch.set(m.id, parsed.chatByMatch?.[m.id] || []);
        }
        this.adminClaimed = Boolean(parsed.adminClaimed);
      }
    } catch (err) {
      console.warn("[store] Could not load persisted state, starting fresh:", err);
    }
    if (!this.matches.has("demo")) {
      const demo = createMatchRecord(
        "demo",
        "IND vs AUS",
        "2nd T20I \xB7 Bilateral Series",
        "Wankhede Stadium, Mumbai",
        TEAM_IND,
        TEAM_AUS,
        "India won the toss and elected to bat first",
        2600,
        false
      );
      this.matches.set(demo.id, demo);
      this.ballsByMatch.set(demo.id, []);
      this.predictionsByMatch.set(demo.id, []);
      this.chatByMatch.set(demo.id, []);
      this.summariesByMatch.set(demo.id, []);
    }
    this.schedulePersist();
  }
  ensureEnvAdmin() {
    const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const envPassword = process.env.ADMIN_PASSWORD?.trim();
    if (!envEmail || !envPassword) return;
    const existing = this.usersByEmail.get(envEmail);
    const passwordHash = hashPassword(envPassword);
    if (existing) {
      existing.role = "admin";
      existing.passwordHash = passwordHash;
      this.adminClaimed = true;
      this.schedulePersist();
      return;
    }
    const admin = {
      id: `usr_${crypto.randomUUID().slice(0, 12)}`,
      email: envEmail,
      name: "Match Admin",
      role: "admin",
      passwordHash,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.users.set(admin.id, admin);
    this.usersByEmail.set(envEmail, admin);
    this.adminClaimed = true;
    this.schedulePersist();
  }
  schedulePersist() {
    this.dirty = true;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushPersist();
    }, 350);
  }
  async flushPersist() {
    if (this.writing || !this.dirty) return;
    this.writing = true;
    this.dirty = false;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const snapshot = {
        version: 1,
        users: [...this.users.values()],
        matches: [...this.matches.values()],
        ballsByMatch: Object.fromEntries(this.ballsByMatch.entries()),
        predictionsByMatch: Object.fromEntries(this.predictionsByMatch.entries()),
        chatByMatch: Object.fromEntries(this.chatByMatch.entries()),
        summariesByMatch: Object.fromEntries(this.summariesByMatch.entries()),
        adminClaimed: this.adminClaimed
      };
      await fs.promises.writeFile(TEMP_PATH, JSON.stringify(snapshot), "utf8");
      await fs.promises.rename(TEMP_PATH, STORE_PATH);
    } catch (err) {
      console.error("[store] Failed to persist state:", err);
      this.dirty = true;
    } finally {
      this.writing = false;
      if (this.dirty) {
        this.schedulePersist();
      }
    }
  }
  // ---- Users & Auth ----
  findUserByEmail(email) {
    return this.usersByEmail.get(email.trim().toLowerCase());
  }
  findUserById(id) {
    return this.users.get(id);
  }
  hasAdmin() {
    if (process.env.ADMIN_EMAIL?.trim() && process.env.ADMIN_PASSWORD?.trim()) return true;
    for (const u of this.users.values()) {
      if (u.role === "admin") return true;
    }
    return this.adminClaimed;
  }
  isAdminClaimOpen() {
    return !this.hasAdmin();
  }
  createUser(email, name, password, role = "fan") {
    const normalized = email.trim().toLowerCase();
    const user = {
      id: `usr_${crypto.randomUUID().slice(0, 12)}`,
      email: normalized,
      name: name.trim(),
      role,
      passwordHash: hashPassword(password),
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.users.set(user.id, user);
    this.usersByEmail.set(normalized, user);
    if (role === "admin") this.adminClaimed = true;
    this.schedulePersist();
    return user;
  }
  getUserPoints(userId) {
    let total = 0;
    for (const preds of this.predictionsByMatch.values()) {
      for (const p of preds) {
        if (p.userId === userId && p.status === "scored") {
          total += p.points;
        }
      }
    }
    return total;
  }
  // ---- Matches ----
  listMatches() {
    return [...this.matches.values()];
  }
  getMatch(id) {
    return this.matches.get(id);
  }
  updateMatch(match) {
    match.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.matches.set(match.id, match);
    this.schedulePersist();
  }
  buildMatchSummary(match, activeViewers = 0) {
    const balls = this.getBalls(match.id);
    const innings1Score = computeInningsScore(match, balls, 1, null);
    const hasInnings2 = match.currentInnings === 2 || balls.some((b) => b.innings === 2);
    const target = hasInnings2 ? innings1Score.runs + 1 : null;
    const innings2Score = hasInnings2 ? computeInningsScore(match, balls, 2, target) : null;
    const activeScore = match.currentInnings === 2 && innings2Score ? innings2Score : innings1Score;
    const currentOver = getCurrentOverNumber(balls, match.currentInnings, match.totalOvers);
    const legalInCurrentInnings = activeScore.legalBalls;
    const completedOvers = Math.floor(legalInCurrentInnings / 6);
    const nextPredictableOver = Math.min(match.totalOvers, completedOvers + 2);
    const predictionOpen = match.status === "live" && completedOvers + 1 < match.totalOvers;
    return {
      id: match.id,
      title: match.title,
      series: match.series,
      venue: match.venue,
      format: match.format,
      totalOvers: match.totalOvers,
      teamA: {
        code: match.teamA.code,
        name: match.teamA.name,
        color: match.teamA.color
      },
      teamB: {
        code: match.teamB.code,
        name: match.teamB.name,
        color: match.teamB.color
      },
      status: match.status,
      currentInnings: match.currentInnings,
      lastSeq: match.lastSeq,
      cycle: match.cycle,
      simulatorPaused: match.simulatorPaused,
      toss: match.toss,
      resultText: match.resultText,
      score: activeScore,
      innings1Score,
      innings2Score,
      activeViewers,
      currentOver,
      nextPredictableOver,
      predictionOpen,
      latestBall: balls[balls.length - 1] || null,
      updatedAt: match.updatedAt
    };
  }
  // ---- Balls ----
  getBalls(matchId) {
    return this.ballsByMatch.get(matchId) || [];
  }
  getBallsSince(matchId, sinceSeq) {
    const balls = this.getBalls(matchId);
    if (sinceSeq <= 0) return [...balls];
    return balls.filter((b) => b.seq > sinceSeq).sort((a, b) => a.seq - b.seq);
  }
  appendBall(matchId, ballData) {
    const match = this.matches.get(matchId);
    if (!match) throw new Error(`Match ${matchId} not found`);
    const nextSeq = match.lastSeq + 1;
    match.lastSeq = nextSeq;
    match.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    const ball = {
      ...ballData,
      id: `${matchId}_s${nextSeq}`,
      matchId,
      seq: nextSeq
    };
    let arr = this.ballsByMatch.get(matchId);
    if (!arr) {
      arr = [];
      this.ballsByMatch.set(matchId, arr);
    }
    arr.push(ball);
    if (arr.length > 1500) {
      arr.splice(0, arr.length - 1500);
    }
    this.schedulePersist();
    return ball;
  }
  updateBallCommentary(matchId, seq, commentary, source) {
    const balls = this.ballsByMatch.get(matchId);
    if (!balls) return null;
    const found = balls.find((b) => b.seq === seq);
    if (!found) return null;
    found.commentary = commentary;
    found.commentarySource = source;
    this.schedulePersist();
    return found;
  }
  clearBallsForNewCycle(matchId) {
    this.ballsByMatch.set(matchId, []);
    this.summariesByMatch.set(matchId, []);
    const preds = this.predictionsByMatch.get(matchId) || [];
    this.predictionsByMatch.set(
      matchId,
      preds.filter((p) => p.status === "scored")
    );
    this.schedulePersist();
  }
  // ---- Predictions & Leaderboard ----
  getPredictions(matchId) {
    return this.predictionsByMatch.get(matchId) || [];
  }
  getUserPredictionForOver(matchId, innings, over, userId) {
    const preds = this.getPredictions(matchId);
    return preds.find(
      (p) => p.status === "pending" && p.innings === innings && p.over === over && p.userId === userId
    );
  }
  hasAnyPredictionForOver(matchId, innings, over, userId, sinceIso) {
    const preds = this.getPredictions(matchId);
    return preds.some(
      (p) => p.innings === innings && p.over === over && p.userId === userId && (!sinceIso || p.createdAt >= sinceIso || p.status === "pending")
    );
  }
  createPrediction(matchId, innings, over, userId, userName, bucket) {
    let arr = this.predictionsByMatch.get(matchId);
    if (!arr) {
      arr = [];
      this.predictionsByMatch.set(matchId, arr);
    }
    const record = {
      id: `pred_${crypto.randomUUID().slice(0, 12)}`,
      matchId,
      innings,
      over,
      userId,
      userName,
      bucket,
      status: "pending",
      actualRuns: null,
      actualBucket: null,
      points: 0,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      scoredAt: null
    };
    arr.push(record);
    this.schedulePersist();
    return record;
  }
  scorePredictionsForOver(matchId, innings, over, actualRuns) {
    const preds = this.getPredictions(matchId);
    const scored = [];
    const now = (/* @__PURE__ */ new Date()).toISOString();
    for (const p of preds) {
      if (p.status === "pending" && p.innings === innings && p.over === over) {
        const result = scorePrediction(p.bucket, actualRuns);
        p.status = "scored";
        p.actualRuns = actualRuns;
        p.actualBucket = result.actualBucket;
        p.points = result.points;
        p.scoredAt = now;
        scored.push({ ...p });
      }
    }
    if (scored.length > 0) this.schedulePersist();
    return scored;
  }
  getLeaderboard(matchId) {
    const preds = this.getPredictions(matchId);
    const map = /* @__PURE__ */ new Map();
    for (const p of preds) {
      let entry = map.get(p.userId);
      if (!entry) {
        entry = {
          userId: p.userId,
          name: p.userName,
          points: 0,
          exactHits: 0,
          adjacentHits: 0,
          totalPredictions: 0,
          scoredPredictions: 0
        };
        map.set(p.userId, entry);
      }
      entry.totalPredictions += 1;
      if (p.status === "scored") {
        entry.scoredPredictions += 1;
        entry.points += p.points;
        if (p.points === 10) entry.exactHits += 1;
        else if (p.points === 3) entry.adjacentHits += 1;
      }
    }
    return [...map.values()].sort(
      (a, b) => b.points - a.points || b.exactHits - a.exactHits || b.adjacentHits - a.adjacentHits || a.name.localeCompare(b.name)
    );
  }
  // ---- Chat ----
  getChat(matchId, limit = 80) {
    const arr = this.chatByMatch.get(matchId) || [];
    return arr.slice(-limit);
  }
  appendChat(matchId, userId, userName, userRole, text) {
    let arr = this.chatByMatch.get(matchId);
    if (!arr) {
      arr = [];
      this.chatByMatch.set(matchId, arr);
    }
    const msg = {
      id: `msg_${crypto.randomUUID().slice(0, 12)}`,
      matchId,
      userId,
      userName,
      userRole,
      text: text.trim(),
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    arr.push(msg);
    if (arr.length > 300) {
      arr.splice(0, arr.length - 300);
    }
    this.schedulePersist();
    return msg;
  }
  // ---- Innings Summaries ----
  getInningsSummaries(matchId) {
    return this.summariesByMatch.get(matchId) || [];
  }
  appendInningsSummary(summary) {
    let arr = this.summariesByMatch.get(summary.matchId);
    if (!arr) {
      arr = [];
      this.summariesByMatch.set(summary.matchId, arr);
    }
    const exists = arr.findIndex(
      (s) => s.innings === summary.innings && s.cycle === summary.cycle
    );
    if (exists >= 0) arr[exists] = summary;
    else arr.push(summary);
    this.schedulePersist();
  }
}
const store = new MatchStore();
export {
  store
};
