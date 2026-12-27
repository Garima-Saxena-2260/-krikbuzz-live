import test from "node:test";
import assert from "node:assert/strict";
import {
  buildGroundedMatchFacts,
  computeInningsScore,
  computeScorecard,
  formatOvers,
  getBucketForRuns,
  scorePrediction
} from "../server/cricketEngine.js";
import { SlidingWindowRateLimiter } from "../server/rateLimit.js";
import { pickNextBowler } from "../server/simulator.js";
const teamA = {
  code: "IND",
  name: "India",
  color: "#1D4ED8",
  players: [
    { id: "p1", name: "R. Sharma", shortName: "R. Sharma", role: "batter" },
    { id: "p2", name: "V. Kohli", shortName: "V. Kohli", role: "batter" },
    { id: "p3", name: "S. Yadav", shortName: "S. Yadav", role: "batter" }
  ]
};
const teamB = {
  code: "AUS",
  name: "Australia",
  color: "#CA8A04",
  players: [
    { id: "b1", name: "M. Starc", shortName: "M. Starc", role: "bowler" },
    { id: "b2", name: "P. Cummins", shortName: "P. Cummins", role: "bowler" }
  ]
};
const sampleMatch = {
  id: "unit-test",
  title: "IND vs AUS",
  series: "Test Series",
  venue: "Mumbai",
  format: "T20",
  totalOvers: 20,
  teamA,
  teamB,
  status: "live",
  currentInnings: 1,
  lastSeq: 3,
  cycle: 1,
  simulatorPaused: true,
  intervalMs: 2500,
  toss: "India bat",
  resultText: null,
  updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
  strikerIndex: 1,
  nonStrikerIndex: 2,
  nextBatterIndex: 3,
  currentBowlerIndex: 0,
  previousBowlerIndex: -1
};
function makeBall(overrides) {
  return {
    id: `b_${overrides.seq}`,
    matchId: "unit-test",
    seq: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    displayOver: "0.1",
    batsmanId: "p1",
    batsman: "R. Sharma",
    nonStrikerId: "p2",
    nonStriker: "V. Kohli",
    bowlerId: "b1",
    bowler: "M. Starc",
    runsOffBat: 0,
    extraRuns: 0,
    totalRuns: 0,
    extraType: null,
    isLegal: true,
    isWicket: false,
    wicketType: null,
    dismissedPlayer: null,
    outcome: "0",
    shotZone: 0,
    commentary: "test",
    commentarySource: "fallback",
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    cycle: 1,
    ...overrides
  };
}
test("formatOvers counts legal deliveries accurately", () => {
  assert.equal(formatOvers(0), "0.0");
  assert.equal(formatOvers(5), "0.5");
  assert.equal(formatOvers(6), "1.0");
  assert.equal(formatOvers(14), "2.2");
});
test("computeInningsScore excludes wides/no-balls from legal ball count", () => {
  const balls = [
    makeBall({ seq: 1, runsOffBat: 4, totalRuns: 4, outcome: "4", displayOver: "0.1" }),
    makeBall({
      seq: 2,
      extraType: "wide",
      extraRuns: 1,
      totalRuns: 1,
      isLegal: false,
      outcome: "WD",
      displayOver: "0.1"
    }),
    makeBall({ seq: 3, runsOffBat: 6, totalRuns: 6, outcome: "6", displayOver: "0.2" }),
    makeBall({
      seq: 4,
      isWicket: true,
      wicketType: "Bowled",
      dismissedPlayer: "R. Sharma",
      outcome: "W",
      displayOver: "0.3"
    })
  ];
  const score = computeInningsScore(sampleMatch, balls, 1, null);
  assert.equal(score.runs, 11);
  assert.equal(score.wickets, 1);
  assert.equal(score.legalBalls, 3);
  assert.equal(score.overs, "0.3");
  assert.equal(score.extras.wides, 1);
  assert.equal(score.fours, 1);
  assert.equal(score.sixes, 1);
  assert.equal(score.runRate, 22);
});
test("scorePrediction awards 10 for exact, 3 for adjacent, 0 otherwise", () => {
  assert.equal(getBucketForRuns(0), "0-5");
  assert.equal(getBucketForRuns(5), "0-5");
  assert.equal(getBucketForRuns(6), "6-10");
  assert.equal(getBucketForRuns(10), "6-10");
  assert.equal(getBucketForRuns(11), "11+");
  assert.equal(scorePrediction("0-5", 4).points, 10);
  assert.equal(scorePrediction("0-5", 8).points, 3);
  assert.equal(scorePrediction("0-5", 14).points, 0);
  assert.equal(scorePrediction("6-10", 12).points, 3);
  assert.equal(scorePrediction("11+", 15).points, 10);
  assert.equal(scorePrediction("11+", 2).points, 0);
});
test("buildGroundedMatchFacts extracts exact top scorer and bowler", () => {
  const balls = [
    makeBall({ seq: 1, batsmanId: "p1", batsman: "R. Sharma", runsOffBat: 6, totalRuns: 6, outcome: "6" }),
    makeBall({ seq: 2, batsmanId: "p2", batsman: "V. Kohli", runsOffBat: 1, totalRuns: 1, outcome: "1" }),
    makeBall({
      seq: 3,
      batsmanId: "p1",
      batsman: "R. Sharma",
      isWicket: true,
      wicketType: "Caught",
      dismissedPlayer: "R. Sharma",
      outcome: "W"
    })
  ];
  const card = computeScorecard(sampleMatch, balls);
  assert.equal(card.innings1.fallOfWickets.length, 1);
  const facts = buildGroundedMatchFacts(sampleMatch, balls, []);
  assert.equal(facts.topScorer?.name, "R. Sharma");
  assert.equal(facts.topScorer?.runs, 6);
  assert.equal(facts.topWicketTaker?.name, "M. Starc");
  assert.equal(facts.topWicketTaker?.wickets, 1);
});
test("SlidingWindowRateLimiter enforces 5 events per 10 seconds", () => {
  const limiter = new SlidingWindowRateLimiter(5, 1e4);
  for (let i = 0; i < 5; i++) {
    assert.equal(limiter.check("fan-1").allowed, true);
  }
  const blocked = limiter.check("fan-1");
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);
  assert.equal(limiter.check("fan-2").allowed, true);
});
test("pickNextBowler enforces strict T20 max 4.0 overs (24 legal balls) across 20 overs", () => {
  const players = [
    { id: "bat1", role: "batter" },
    { id: "wk1", role: "keeper" },
    { id: "ar1", role: "allrounder" },
    { id: "ar2", role: "allrounder" },
    { id: "bw1", role: "bowler" },
    { id: "bw2", role: "bowler" },
    { id: "bw3", role: "bowler" }
  ];
  const legalByBowler = /* @__PURE__ */ new Map();
  let current = 4;
  for (let over = 1; over <= 20; over++) {
    const id = players[current].id;
    const before = legalByBowler.get(id) || 0;
    assert.ok(before < 24, `Bowler ${id} exceeded 4.0 overs before over ${over}`);
    legalByBowler.set(id, before + 6);
    if (over < 20) {
      const next = pickNextBowler(players, current, legalByBowler);
      assert.notEqual(next, current, "Bowler cannot bowl consecutive overs");
      current = next;
    }
  }
  assert.ok(legalByBowler.size >= 5, "At least 5 bowlers must share 20 T20 overs");
  for (const [id, balls] of legalByBowler.entries()) {
    assert.ok(balls <= 24, `Bowler ${id} bowled ${balls} legal balls (> 24)`);
  }
});
