import { store } from "./store.js";
import {
  buildGroundedMatchFacts,
  computeInningsScore,
  formatOvers,
  getActiveTeams
} from "./cricketEngine.js";
import {
  buildFallbackCommentary,
  generateBallCommentary,
  generateInningsSummary
} from "./ai.js";
const WICKET_TYPES = ["Caught", "Bowled", "LBW", "Stumped", "Run out"];
function pickRandomOutcome() {
  const r = Math.random();
  if (r < 0.3) return { outcome: "0", runsOffBat: 0 };
  if (r < 0.57) return { outcome: "1", runsOffBat: 1 };
  if (r < 0.69) return { outcome: "2", runsOffBat: 2 };
  if (r < 0.8) return { outcome: "4", runsOffBat: 4 };
  if (r < 0.88) return { outcome: "6", runsOffBat: 6 };
  if (r < 0.925) return { outcome: "W", runsOffBat: 0, isWicket: true, wicketType: WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)] };
  if (r < 0.96) return { outcome: "WD", runsOffBat: 0, extraType: "wide" };
  if (r < 0.985) return { outcome: "NB", runsOffBat: Math.random() < 0.3 ? 4 : Math.random() < 0.5 ? 1 : 0, extraType: "noball" };
  return { outcome: "LB", runsOffBat: 1, extraType: "legbye" };
}
const MAX_LEGAL_BALLS_PER_BOWLER_T20 = 24;
function countLegalBallsByBowler(balls, innings) {
  const counts = /* @__PURE__ */ new Map();
  for (const b of balls) {
    if (b.innings === innings && b.isLegal) {
      counts.set(b.bowlerId, (counts.get(b.bowlerId) || 0) + 1);
    }
  }
  return counts;
}
function pickNextBowler(bowlingPlayers, currentIdx, legalByBowler) {
  const primaryIndices = [];
  const allNonKeeperIndices = [];
  bowlingPlayers.forEach((p, idx) => {
    if (p.role === "bowler" || p.role === "allrounder") primaryIndices.push(idx);
    if (p.role !== "keeper") allNonKeeperIndices.push(idx);
  });
  const eligible = (indices) => indices.filter(
    (i) => i !== currentIdx && (legalByBowler.get(bowlingPlayers[i].id) || 0) < MAX_LEGAL_BALLS_PER_BOWLER_T20
  );
  let pool = eligible(primaryIndices);
  if (pool.length === 0) pool = eligible(allNonKeeperIndices);
  if (pool.length === 0) {
    const fallback = bowlingPlayers.map((_, i) => i).filter((i) => i !== currentIdx);
    pool = fallback.length > 0 ? fallback : [currentIdx];
  }
  const minBalls = Math.min(...pool.map((i) => legalByBowler.get(bowlingPlayers[i].id) || 0));
  const balanced = pool.filter(
    (i) => (legalByBowler.get(bowlingPlayers[i].id) || 0) <= minBalls + 6
  );
  const finalPool = balanced.length > 0 ? balanced : pool;
  return finalPool[Math.floor(Math.random() * finalPool.length)];
}
class BallSimulator {
  hub;
  timers = /* @__PURE__ */ new Map();
  breakTimers = /* @__PURE__ */ new Map();
  constructor(hub) {
    this.hub = hub;
  }
  startAll() {
    for (const match of store.listMatches()) {
      const existing = store.getBalls(match.id);
      if (existing.length === 0) {
        const seedCount = match.id === "demo" ? 14 : 9;
        for (let i = 0; i < seedCount; i++) {
          this.deliverBall(match.id, void 0, { silent: true, skipAi: true });
        }
      }
      this.scheduleNext(match.id);
    }
  }
  scheduleNext(matchId) {
    this.clearTimer(matchId);
    const match = store.getMatch(matchId);
    if (!match || match.simulatorPaused) return;
    if (match.status !== "live") return;
    const interval = Math.max(1200, Math.min(3e3, match.intervalMs || 2600));
    const timer = setTimeout(() => {
      const latest = store.getMatch(matchId);
      if (!latest || latest.simulatorPaused || latest.status !== "live") return;
      this.deliverBall(matchId);
      const after = store.getMatch(matchId);
      if (after && after.status === "live" && !after.simulatorPaused) {
        this.scheduleNext(matchId);
      }
    }, interval);
    this.timers.set(matchId, timer);
  }
  clearTimer(matchId) {
    const t = this.timers.get(matchId);
    if (t) {
      clearTimeout(t);
      this.timers.delete(matchId);
    }
    const bt = this.breakTimers.get(matchId);
    if (bt) {
      clearTimeout(bt);
      this.breakTimers.delete(matchId);
    }
  }
  deliverBall(matchId, custom, options) {
    const match = store.getMatch(matchId);
    if (!match) return null;
    if (match.status !== "live") {
      if (match.status === "innings_break") {
        this.startSecondInnings(match);
      } else {
        this.resetMatchCycle(match);
      }
    }
    const ballsBefore = store.getBalls(matchId);
    const innings = match.currentInnings;
    const { batting, bowling } = getActiveTeams(match, innings);
    const inningsBallsBefore = ballsBefore.filter((b) => b.innings === innings);
    const legalBefore = inningsBallsBefore.filter((b) => b.isLegal).length;
    const over = Math.min(match.totalOvers, Math.floor(legalBefore / 6) + 1);
    const choice = custom && Object.keys(custom).length > 0 ? custom : pickRandomOutcome();
    const extraType = choice.extraType ?? null;
    const isLegal = extraType !== "wide" && extraType !== "noball";
    const isWicket = Boolean(choice.isWicket) && extraType !== "wide" && extraType !== "noball";
    const rawRunsOffBat = Math.max(0, Math.min(6, Number(choice.runsOffBat ?? 0)));
    let extraRuns = 0;
    let runsOffBat = rawRunsOffBat;
    let totalRuns = 0;
    let outcome = choice.outcome || String(rawRunsOffBat);
    if (extraType === "wide") {
      extraRuns = 1;
      runsOffBat = 0;
      totalRuns = 1;
      outcome = "WD";
    } else if (extraType === "noball") {
      extraRuns = 1;
      totalRuns = 1 + runsOffBat;
      outcome = "NB";
    } else if (extraType === "legbye" || extraType === "bye") {
      extraRuns = Math.max(1, rawRunsOffBat || 1);
      runsOffBat = 0;
      totalRuns = extraRuns;
      outcome = extraType === "legbye" ? "LB" : "B";
    } else if (isWicket) {
      runsOffBat = 0;
      totalRuns = 0;
      outcome = "W";
    } else {
      totalRuns = runsOffBat;
      outcome = String(runsOffBat);
    }
    const striker = batting.players[match.strikerIndex] || batting.players[0];
    const nonStriker = batting.players[match.nonStrikerIndex] || batting.players[1];
    const legalByBowlerBefore = countLegalBallsByBowler(ballsBefore, innings);
    if ((legalByBowlerBefore.get(bowling.players[match.currentBowlerIndex]?.id || "") || 0) >= MAX_LEGAL_BALLS_PER_BOWLER_T20) {
      match.previousBowlerIndex = match.currentBowlerIndex;
      match.currentBowlerIndex = pickNextBowler(
        bowling.players,
        match.previousBowlerIndex,
        legalByBowlerBefore
      );
    }
    const bowler = bowling.players[match.currentBowlerIndex] || bowling.players[bowling.players.length - 1];
    const legalAfter = legalBefore + (isLegal ? 1 : 0);
    const ballInOver = isLegal ? (legalAfter - 1) % 6 + 1 : legalBefore % 6;
    const displayOver = formatOvers(legalAfter);
    const shotZone = runsOffBat > 0 ? Math.floor(Math.random() * 8) : null;
    const wicketType = isWicket ? choice.wicketType || "Caught" : null;
    const dismissedPlayer = isWicket ? striker.name : null;
    const prelimBall = store.appendBall(matchId, {
      innings,
      over,
      ballInOver,
      displayOver,
      batsmanId: striker.id,
      batsman: striker.name,
      nonStrikerId: nonStriker.id,
      nonStriker: nonStriker.name,
      bowlerId: bowler.id,
      bowler: bowler.name,
      runsOffBat,
      extraRuns,
      totalRuns,
      extraType,
      isLegal,
      isWicket,
      wicketType,
      dismissedPlayer,
      outcome,
      shotZone,
      commentary: "",
      commentarySource: "pending",
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      cycle: match.cycle
    });
    const allBallsNow = store.getBalls(matchId);
    const inn1Score = computeInningsScore(match, allBallsNow, 1, null);
    const target = innings === 2 ? inn1Score.runs + 1 : null;
    const activeScore = innings === 2 ? computeInningsScore(match, allBallsNow, 2, target) : inn1Score;
    const instantLine = buildFallbackCommentary(prelimBall, activeScore);
    prelimBall.commentary = instantLine;
    prelimBall.commentarySource = options?.skipAi ? "fallback" : "pending";
    if (isWicket) {
      if (activeScore.wickets < 10 && match.nextBatterIndex < batting.players.length) {
        match.strikerIndex = match.nextBatterIndex;
        match.nextBatterIndex += 1;
      }
    } else if (runsOffBat % 2 === 1 && extraType !== "wide" || extraType === "legbye" && extraRuns % 2 === 1 || extraType === "bye" && extraRuns % 2 === 1) {
      const tmp = match.strikerIndex;
      match.strikerIndex = match.nonStrikerIndex;
      match.nonStrikerIndex = tmp;
    }
    const overCompleted = isLegal && legalAfter > 0 && legalAfter % 6 === 0;
    if (overCompleted) {
      const overRuns = activeScore.overRuns[over] || 0;
      const scoredPredictions = store.scorePredictionsForOver(matchId, innings, over, overRuns);
      if (scoredPredictions.length > 0 && !options?.silent) {
        const leaderboard = store.getLeaderboard(matchId);
        this.hub.broadcastEvent(matchId, {
          type: "prediction_scored",
          matchId,
          innings,
          over,
          actualRuns: overRuns,
          scored: scoredPredictions
        });
        this.hub.broadcastEvent(matchId, {
          type: "leaderboard_update",
          matchId,
          leaderboard
        });
      }
      const tmp = match.strikerIndex;
      match.strikerIndex = match.nonStrikerIndex;
      match.nonStrikerIndex = tmp;
      match.previousBowlerIndex = match.currentBowlerIndex;
      const legalByBowlerAfter = countLegalBallsByBowler(allBallsNow, innings);
      match.currentBowlerIndex = pickNextBowler(
        bowling.players,
        match.previousBowlerIndex,
        legalByBowlerAfter
      );
    }
    store.updateMatch(match);
    if (!options?.silent) {
      this.hub.broadcastBall(prelimBall, activeScore);
    }
    if (!options?.silent && !options?.skipAi) {
      void generateBallCommentary(prelimBall, activeScore).then((result) => {
        store.updateBallCommentary(matchId, prelimBall.seq, result.text, result.source);
        this.hub.broadcastEvent(matchId, {
          type: "commentary_update",
          matchId,
          seq: prelimBall.seq,
          commentary: result.text,
          commentarySource: result.source
        });
      });
    }
    const allOut = activeScore.wickets >= 10;
    const oversDone = activeScore.legalBalls >= match.totalOvers * 6;
    const chaseComplete = innings === 2 && target !== null && activeScore.runs >= target;
    if (innings === 1 && (allOut || oversDone)) {
      this.handleInningsEnd(match, 1, activeScore.runs, activeScore.wickets, activeScore.overs);
    } else if (innings === 2 && (allOut || oversDone || chaseComplete)) {
      const winnerText = target !== null && activeScore.runs >= target ? `${match.teamB.name} won by ${10 - activeScore.wickets} wicket${10 - activeScore.wickets === 1 ? "" : "s"}` : activeScore.runs === inn1Score.runs ? "Match tied!" : `${match.teamA.name} won by ${inn1Score.runs - activeScore.runs} run${inn1Score.runs - activeScore.runs === 1 ? "" : "s"}`;
      this.handleMatchEnd(match, winnerText, activeScore.runs, activeScore.wickets, activeScore.overs);
    }
    return { ball: prelimBall, score: activeScore };
  }
  forceEndInnings(matchId) {
    const match = store.getMatch(matchId);
    if (!match) return;
    const balls = store.getBalls(matchId);
    const activeScore = computeInningsScore(
      match,
      balls,
      match.currentInnings,
      match.currentInnings === 2 ? computeInningsScore(match, balls, 1).runs + 1 : null
    );
    if (match.currentInnings === 1) {
      this.handleInningsEnd(match, 1, activeScore.runs, activeScore.wickets, activeScore.overs);
    } else {
      const inn1 = computeInningsScore(match, balls, 1);
      const text = activeScore.runs >= inn1.runs + 1 ? `${match.teamB.name} won by ${10 - activeScore.wickets} wickets` : `${match.teamA.name} won by ${inn1.runs - activeScore.runs} runs`;
      this.handleMatchEnd(match, text, activeScore.runs, activeScore.wickets, activeScore.overs);
    }
  }
  forceCompleteOver(matchId) {
    const match = store.getMatch(matchId);
    if (!match || match.status !== "live") return;
    const balls = store.getBalls(matchId).filter((b) => b.innings === match.currentInnings && b.isLegal);
    const needed = 6 - balls.length % 6;
    for (let i = 0; i < needed; i++) {
      const current = store.getMatch(matchId);
      if (!current || current.status !== "live") break;
      const nonWicket = Math.random() < 0.25 ? { outcome: "4", runsOffBat: 4 } : { outcome: String(Math.floor(Math.random() * 3)), runsOffBat: Math.floor(Math.random() * 3) };
      this.deliverBall(matchId, nonWicket);
    }
  }
  handleInningsEnd(match, innings, runs, wickets, overs) {
    match.status = "innings_break";
    store.updateMatch(match);
    this.clearTimer(match.id);
    const team = innings === 1 ? match.teamA : match.teamB;
    const scoreLine = `${runs}/${wickets} (${overs} ov)`;
    const balls = store.getBalls(match.id);
    const facts = buildGroundedMatchFacts(match, balls, store.getInningsSummaries(match.id));
    this.hub.broadcastEvent(match.id, {
      type: "status",
      matchId: match.id,
      status: "innings_break",
      message: `${team.name} finished on ${scoreLine}. Second innings begins shortly.`
    });
    void generateInningsSummary(
      match.id,
      innings,
      match.cycle,
      team.code,
      team.name,
      facts,
      scoreLine
    ).then((summary) => {
      store.appendInningsSummary(summary);
      this.hub.broadcastEvent(match.id, {
        type: "innings_summary",
        matchId: match.id,
        summary
      });
    });
    const bt = setTimeout(() => {
      const latest = store.getMatch(match.id);
      if (!latest || latest.status !== "innings_break") return;
      this.startSecondInnings(latest);
      if (!latest.simulatorPaused) this.scheduleNext(latest.id);
    }, 8e3);
    this.breakTimers.set(match.id, bt);
  }
  startSecondInnings(match) {
    match.currentInnings = 2;
    match.status = "live";
    match.strikerIndex = 0;
    match.nonStrikerIndex = 1;
    match.nextBatterIndex = 2;
    match.currentBowlerIndex = 9;
    match.previousBowlerIndex = -1;
    store.updateMatch(match);
    this.hub.broadcastEvent(match.id, {
      type: "match_update",
      matchId: match.id,
      match: store.buildMatchSummary(match, this.hub.getViewerCount(match.id))
    });
  }
  handleMatchEnd(match, resultText, runs, wickets, overs) {
    match.status = "completed";
    match.resultText = resultText;
    store.updateMatch(match);
    this.clearTimer(match.id);
    const balls = store.getBalls(match.id);
    const facts = buildGroundedMatchFacts(match, balls, store.getInningsSummaries(match.id));
    const scoreLine = `${runs}/${wickets} (${overs} ov)`;
    this.hub.broadcastEvent(match.id, {
      type: "status",
      matchId: match.id,
      status: "completed",
      resultText
    });
    void generateInningsSummary(
      match.id,
      2,
      match.cycle,
      match.teamB.code,
      match.teamB.name,
      facts,
      scoreLine
    ).then((summary) => {
      store.appendInningsSummary(summary);
      this.hub.broadcastEvent(match.id, {
        type: "innings_summary",
        matchId: match.id,
        summary
      });
    });
    const bt = setTimeout(() => {
      const latest = store.getMatch(match.id);
      if (!latest) return;
      this.resetMatchCycle(latest);
      if (!latest.simulatorPaused) this.scheduleNext(latest.id);
    }, 12e3);
    this.breakTimers.set(match.id, bt);
  }
  resetMatchCycle(match) {
    this.clearTimer(match.id);
    match.cycle += 1;
    match.currentInnings = 1;
    match.status = "live";
    match.resultText = null;
    match.strikerIndex = 0;
    match.nonStrikerIndex = 1;
    match.nextBatterIndex = 2;
    match.currentBowlerIndex = 8;
    match.previousBowlerIndex = -1;
    store.clearBallsForNewCycle(match.id);
    store.updateMatch(match);
    this.hub.broadcastEvent(match.id, {
      type: "cycle_reset",
      matchId: match.id,
      cycle: match.cycle,
      lastSeq: match.lastSeq,
      match: store.buildMatchSummary(match, this.hub.getViewerCount(match.id))
    });
  }
  stopAll() {
    for (const id of this.timers.keys()) {
      this.clearTimer(id);
    }
    for (const id of this.breakTimers.keys()) {
      this.clearTimer(id);
    }
  }
}
export {
  BallSimulator,
  pickNextBowler
};
