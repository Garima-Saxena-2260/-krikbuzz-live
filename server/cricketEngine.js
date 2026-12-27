const PREDICTION_BUCKETS = ["0-5", "6-10", "11+"];
function formatOvers(legalBalls) {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}
function getBucketForRuns(runs) {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}
function scorePrediction(predicted, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  if (predicted === actualBucket) {
    return { points: 10, actualBucket, tier: "exact" };
  }
  const pIdx = PREDICTION_BUCKETS.indexOf(predicted);
  const aIdx = PREDICTION_BUCKETS.indexOf(actualBucket);
  if (Math.abs(pIdx - aIdx) === 1) {
    return { points: 3, actualBucket, tier: "adjacent" };
  }
  return { points: 0, actualBucket, tier: "miss" };
}
function getActiveTeams(match, innings) {
  if (innings === 1) {
    return { batting: match.teamA, bowling: match.teamB };
  }
  return { batting: match.teamB, bowling: match.teamA };
}
function computeInningsScore(match, allBalls, innings, target = null) {
  const { batting, bowling } = getActiveTeams(match, innings);
  const balls = allBalls.filter((b) => b.innings === innings);
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let wides = 0;
  let noBalls = 0;
  let byes = 0;
  let legByes = 0;
  let fours = 0;
  let sixes = 0;
  const overRuns = {};
  const overWickets = {};
  for (const ball of balls) {
    runs += ball.totalRuns;
    if (ball.isWicket && wickets < 10) wickets += 1;
    if (ball.isLegal) legalBalls += 1;
    if (ball.extraType === "wide") wides += ball.extraRuns;
    if (ball.extraType === "noball") noBalls += ball.extraRuns;
    if (ball.extraType === "bye") byes += ball.extraRuns;
    if (ball.extraType === "legbye") legByes += ball.extraRuns;
    if (ball.runsOffBat === 4 && ball.extraType !== "bye" && ball.extraType !== "legbye") fours += 1;
    if (ball.runsOffBat === 6 && ball.extraType !== "bye" && ball.extraType !== "legbye") sixes += 1;
    overRuns[ball.over] = (overRuns[ball.over] || 0) + ball.totalRuns;
    if (ball.isWicket) {
      overWickets[ball.over] = (overWickets[ball.over] || 0) + 1;
    }
  }
  const runRate = legalBalls > 0 ? Number((runs / legalBalls * 6).toFixed(2)) : 0;
  const maxBalls = match.totalOvers * 6;
  const ballsRemaining = target !== null ? Math.max(0, maxBalls - legalBalls) : null;
  const requiredRuns = target !== null ? Math.max(0, target - runs) : null;
  const requiredRunRate = target !== null && ballsRemaining !== null && ballsRemaining > 0 && requiredRuns !== null ? Number((requiredRuns / ballsRemaining * 6).toFixed(2)) : null;
  const sortedOvers = Object.keys(overRuns).map(Number).sort((a, b) => a - b);
  let cumulative = 0;
  const runRateByOver = sortedOvers.map((over) => {
    cumulative += overRuns[over];
    const completedInOver = balls.filter((b) => b.over === over && b.isLegal).length;
    const oversPlayed = over - 1 + Math.max(1, completedInOver) / 6;
    return {
      over,
      runs: overRuns[over],
      totalRuns: cumulative,
      runRate: Number((cumulative / oversPlayed).toFixed(2)),
      wickets: overWickets[over] || 0
    };
  });
  const currentOverNum = balls.length === 0 ? 1 : Math.min(match.totalOvers, Math.floor(legalBalls / 6) + 1);
  const lastBall = balls[balls.length - 1];
  const displayOverNum = lastBall ? lastBall.over : currentOverNum;
  const currentOverBalls = balls.filter((b) => b.over === displayOverNum);
  return {
    innings,
    battingTeam: batting.name,
    battingTeamCode: batting.code,
    bowlingTeam: bowling.name,
    bowlingTeamCode: bowling.code,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    extras: {
      total: wides + noBalls + byes + legByes,
      wides,
      noBalls,
      byes,
      legByes
    },
    fours,
    sixes,
    target,
    requiredRuns,
    ballsRemaining,
    requiredRunRate,
    overRuns,
    runRateByOver,
    currentOverBalls
  };
}
function computeInningsDetails(match, allBalls, innings, target) {
  const { batting, bowling } = getActiveTeams(match, innings);
  const balls = allBalls.filter((b) => b.innings === innings);
  const score = computeInningsScore(match, allBalls, innings, target);
  const batterMap = /* @__PURE__ */ new Map();
  const bowlerMap = /* @__PURE__ */ new Map();
  const fallOfWickets = [];
  const getBatter = (id) => {
    let entry = batterMap.get(id);
    if (!entry) {
      const info = batting.players.find((p) => p.id === id);
      entry = {
        playerId: id,
        name: info?.name || id,
        shortName: info?.shortName || id,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: "not out",
        isOnStrike: false,
        isAtCrease: false
      };
      batterMap.set(id, entry);
    }
    return entry;
  };
  const getBowler = (id) => {
    let entry = bowlerMap.get(id);
    if (!entry) {
      const info = bowling.players.find((p) => p.id === id);
      entry = {
        playerId: id,
        name: info?.name || id,
        shortName: info?.shortName || id,
        legalBalls: 0,
        overs: "0.0",
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        wides: 0,
        noBalls: 0,
        dots: 0,
        isBowling: false
      };
      bowlerMap.set(id, entry);
    }
    return entry;
  };
  let runningRuns = 0;
  let runningWickets = 0;
  let runningLegal = 0;
  const overSummariesMap = /* @__PURE__ */ new Map();
  const bowlerOverRuns = /* @__PURE__ */ new Map();
  const bowlerOverLegal = /* @__PURE__ */ new Map();
  for (const ball of balls) {
    runningRuns += ball.totalRuns;
    if (ball.isLegal) runningLegal += 1;
    const bat = getBatter(ball.batsmanId);
    const non = getBatter(ball.nonStrikerId);
    void non;
    if (ball.extraType !== "wide") {
      bat.balls += 1;
    }
    if (ball.extraType !== "bye" && ball.extraType !== "legbye") {
      bat.runs += ball.runsOffBat;
      if (ball.runsOffBat === 4) bat.fours += 1;
      if (ball.runsOffBat === 6) bat.sixes += 1;
    }
    bat.strikeRate = bat.balls > 0 ? Number((bat.runs / bat.balls * 100).toFixed(1)) : 0;
    const bowl = getBowler(ball.bowlerId);
    if (ball.isLegal) bowl.legalBalls += 1;
    if (ball.extraType !== "bye" && ball.extraType !== "legbye") {
      bowl.runs += ball.totalRuns;
    }
    if (ball.extraType === "wide") bowl.wides += 1;
    if (ball.extraType === "noball") bowl.noBalls += 1;
    if (ball.isLegal && ball.totalRuns === 0) bowl.dots += 1;
    if (ball.isWicket && ball.wicketType !== "Run out") {
      bowl.wickets += 1;
    }
    bowl.overs = formatOvers(bowl.legalBalls);
    bowl.economy = bowl.legalBalls > 0 ? Number((bowl.runs / bowl.legalBalls * 6).toFixed(2)) : 0;
    const boKey = `${ball.over}:${ball.bowlerId}`;
    const concededForMaiden = ball.extraType === "bye" || ball.extraType === "legbye" ? 0 : ball.totalRuns;
    bowlerOverRuns.set(boKey, (bowlerOverRuns.get(boKey) || 0) + concededForMaiden);
    if (ball.isLegal) {
      const legalCount = (bowlerOverLegal.get(boKey) || 0) + 1;
      bowlerOverLegal.set(boKey, legalCount);
      if (legalCount === 6 && (bowlerOverRuns.get(boKey) || 0) === 0) {
        bowl.maidens += 1;
      }
    }
    if (ball.isWicket) {
      runningWickets = Math.min(10, runningWickets + 1);
      const dismissedName = ball.dismissedPlayer || ball.batsman;
      const dismissedPlayer = [...batterMap.values()].find((p) => p.name === dismissedName) || bat;
      dismissedPlayer.isOut = true;
      const dismissalText = ball.wicketType === "Bowled" ? `b ${ball.bowler}` : ball.wicketType === "LBW" ? `lbw b ${ball.bowler}` : ball.wicketType === "Stumped" ? `st wk b ${ball.bowler}` : ball.wicketType === "Run out" ? `run out` : `c fielder b ${ball.bowler}`;
      dismissedPlayer.dismissal = dismissalText;
      fallOfWickets.push({
        wicketNumber: runningWickets,
        runs: runningRuns,
        overs: formatOvers(runningLegal),
        player: dismissedPlayer.name,
        dismissal: dismissalText
      });
    }
    let overSummary = overSummariesMap.get(ball.over);
    if (!overSummary) {
      overSummary = {
        innings,
        over: ball.over,
        runs: 0,
        wickets: 0,
        bowler: ball.bowler,
        balls: [],
        completed: false
      };
      overSummariesMap.set(ball.over, overSummary);
    }
    overSummary.runs += ball.totalRuns;
    if (ball.isWicket) overSummary.wickets += 1;
    overSummary.balls.push(ball);
    if (overSummary.balls.filter((b) => b.isLegal).length >= 6) {
      overSummary.completed = true;
    }
  }
  if (match.currentInnings === innings && match.status === "live") {
    const striker = batting.players[match.strikerIndex];
    const nonStriker = batting.players[match.nonStrikerIndex];
    const activeBowler = bowling.players[match.currentBowlerIndex];
    if (striker) {
      const s = getBatter(striker.id);
      s.isAtCrease = true;
      s.isOnStrike = true;
    }
    if (nonStriker) {
      const ns = getBatter(nonStriker.id);
      ns.isAtCrease = true;
      ns.isOnStrike = false;
    }
    if (activeBowler) {
      getBowler(activeBowler.id).isBowling = true;
    }
  }
  const overSummaries = [...overSummariesMap.values()].sort((a, b) => b.over - a.over);
  return {
    score,
    batters: [...batterMap.values()],
    bowlers: [...bowlerMap.values()].filter((b) => b.legalBalls > 0 || b.wides > 0 || b.noBalls > 0 || b.isBowling),
    fallOfWickets,
    overSummaries
  };
}
function computeScorecard(match, allBalls) {
  const innings1 = computeInningsDetails(match, allBalls, 1, null);
  const hasInnings2 = match.currentInnings === 2 || allBalls.some((b) => b.innings === 2);
  const target = hasInnings2 ? innings1.score.runs + 1 : null;
  const innings2 = hasInnings2 ? computeInningsDetails(match, allBalls, 2, target) : null;
  const activeBalls = allBalls.filter((b) => b.innings === match.currentInnings);
  let pRuns = 0;
  let pBalls = 0;
  for (let i = activeBalls.length - 1; i >= 0; i--) {
    if (activeBalls[i].isWicket) break;
    pRuns += activeBalls[i].totalRuns;
    if (activeBalls[i].isLegal) pBalls += 1;
  }
  const activeTeams = getActiveTeams(match, match.currentInnings);
  const pBatters = [
    activeTeams.batting.players[match.strikerIndex]?.name,
    activeTeams.batting.players[match.nonStrikerIndex]?.name
  ].filter(Boolean);
  return {
    matchId: match.id,
    currentInnings: match.currentInnings,
    innings1,
    innings2,
    currentPartnership: {
      runs: pRuns,
      balls: pBalls,
      batters: pBatters
    },
    resultText: match.resultText
  };
}
function getCurrentOverNumber(balls, innings, totalOvers) {
  const legal = balls.filter((b) => b.innings === innings && b.isLegal).length;
  return Math.min(totalOvers, Math.floor(legal / 6) + 1);
}
function computeScoreAtSeq(match, allBalls, targetBall) {
  const slice = allBalls.filter((b) => b.seq <= targetBall.seq);
  const target = targetBall.innings === 2 ? computeInningsScore(match, slice, 1, null).runs + 1 : null;
  return computeInningsScore(match, slice, targetBall.innings, target);
}
function buildGroundedMatchFacts(match, balls, inningsSummaries) {
  const scorecard = computeScorecard(match, balls);
  const allBatters = [
    ...scorecard.innings1.batters.map((b) => ({
      team: match.teamA.code,
      innings: 1,
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.strikeRate,
      status: b.isOut ? b.dismissal : "not out"
    })),
    ...scorecard.innings2?.batters.map((b) => ({
      team: match.teamB.code,
      innings: 2,
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.strikeRate,
      status: b.isOut ? b.dismissal : "not out"
    })) || []
  ];
  const allBowlers = [
    ...scorecard.innings1.bowlers.map((b) => ({
      team: match.teamB.code,
      innings: 1,
      name: b.name,
      overs: b.overs,
      maidens: b.maidens,
      runs: b.runs,
      wickets: b.wickets,
      economy: b.economy,
      dots: b.dots
    })),
    ...scorecard.innings2?.bowlers.map((b) => ({
      team: match.teamA.code,
      innings: 2,
      name: b.name,
      overs: b.overs,
      maidens: b.maidens,
      runs: b.runs,
      wickets: b.wickets,
      economy: b.economy,
      dots: b.dots
    })) || []
  ];
  const topScorer = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] || null;
  const topWicketTaker = [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.economy - b.economy)[0] || null;
  const activeInnings = scorecard.currentInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;
  const allOvers = [
    ...scorecard.innings1.overSummaries.map((o) => ({
      innings: 1,
      over: o.over,
      runs: o.runs,
      wickets: o.wickets,
      bowler: o.bowler
    })),
    ...scorecard.innings2?.overSummaries.map((o) => ({
      innings: 2,
      over: o.over,
      runs: o.runs,
      wickets: o.wickets,
      bowler: o.bowler
    })) || []
  ];
  const highestOver = [...allOvers].sort((a, b) => b.runs - a.runs)[0] || null;
  const recentBalls = balls.slice(-8).map((b) => ({
    seq: b.seq,
    innings: b.innings,
    over: b.displayOver,
    batsman: b.batsman,
    bowler: b.bowler,
    outcome: b.outcome,
    runs: b.totalRuns,
    isWicket: b.isWicket,
    wicketType: b.wicketType,
    extraType: b.extraType
  }));
  return {
    matchId: match.id,
    title: match.title,
    series: match.series,
    venue: match.venue,
    toss: match.toss,
    status: match.status,
    resultText: match.resultText,
    totalRecordedDeliveries: balls.length,
    currentInnings: scorecard.currentInnings,
    innings1: {
      team: `${match.teamA.name} (${match.teamA.code})`,
      runs: scorecard.innings1.score.runs,
      wickets: scorecard.innings1.score.wickets,
      overs: scorecard.innings1.score.overs,
      runRate: scorecard.innings1.score.runRate,
      fours: scorecard.innings1.score.fours,
      sixes: scorecard.innings1.score.sixes,
      extras: scorecard.innings1.score.extras,
      fallOfWickets: scorecard.innings1.fallOfWickets
    },
    innings2: scorecard.innings2 ? {
      team: `${match.teamB.name} (${match.teamB.code})`,
      runs: scorecard.innings2.score.runs,
      wickets: scorecard.innings2.score.wickets,
      overs: scorecard.innings2.score.overs,
      runRate: scorecard.innings2.score.runRate,
      target: scorecard.innings2.score.target,
      requiredRuns: scorecard.innings2.score.requiredRuns,
      ballsRemaining: scorecard.innings2.score.ballsRemaining,
      requiredRunRate: scorecard.innings2.score.requiredRunRate,
      fours: scorecard.innings2.score.fours,
      sixes: scorecard.innings2.score.sixes,
      extras: scorecard.innings2.score.extras,
      fallOfWickets: scorecard.innings2.fallOfWickets
    } : null,
    currentPartnership: scorecard.currentPartnership,
    currentBattersAtCrease: activeInnings.batters.filter((b) => b.isAtCrease).map((b) => ({
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      strikeRate: b.strikeRate,
      onStrike: b.isOnStrike
    })),
    currentBowler: activeInnings.bowlers.find((b) => b.isBowling) || null,
    topScorer,
    topWicketTaker,
    highestOver,
    batters: allBatters,
    bowlers: allBowlers,
    overSummaries: allOvers,
    recentBalls,
    inningsSummaries: inningsSummaries.map((s) => ({
      innings: s.innings,
      team: s.teamCode,
      scoreLine: s.scoreLine,
      headline: s.headline,
      highlights: s.highlights
    }))
  };
}
export {
  PREDICTION_BUCKETS,
  buildGroundedMatchFacts,
  computeInningsScore,
  computeScoreAtSeq,
  computeScorecard,
  formatOvers,
  getActiveTeams,
  getBucketForRuns,
  getCurrentOverNumber,
  scorePrediction
};
