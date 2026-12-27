import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Bell,
  Home,
  Lock,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trophy,
  Volume2,
  WifiOff,
  X
} from "lucide-react";
import { api, ApiError } from "./lib/api";
import { useOnlineStatus } from "./hooks/useOnlineStatus";
const NAV_ITEMS = [
  { id: "home", label: "Overview", short: "Home", icon: Home },
  { id: "feed", label: "Ball-by-Ball", short: "Feed", icon: Activity },
  { id: "predict", label: "Predictions", short: "Predict", icon: Target },
  { id: "leaderboard", label: "Leaderboard", short: "Ranks", icon: Trophy },
  { id: "chat", label: "Fan Chat", short: "Chat", icon: MessageSquare },
  { id: "ask", label: "Ask AI", short: "Ask AI", icon: Sparkles }
];
const DEMO_SEQUENCE = [
  {
    outcome: "0",
    label: "DOT",
    runsOffBat: 0,
    isWicket: false,
    shotZone: 2,
    commentary: "Good length outside off, defended solidly back down the pitch."
  },
  {
    outcome: "1",
    label: "1 RUN",
    runsOffBat: 1,
    isWicket: false,
    shotZone: 5,
    commentary: "Pushed gently into the gap past mid-wicket for a brisk single."
  },
  {
    outcome: "4",
    label: "FOUR",
    runsOffBat: 4,
    isWicket: false,
    shotZone: 2,
    commentary: "Crisp cover drive races across the outfield to the boundary rope!"
  },
  {
    outcome: "6",
    label: "SIX",
    runsOffBat: 6,
    isWicket: false,
    shotZone: 7,
    commentary: "High and handsome over long-on \u2014 sails deep beyond the rope for six!"
  },
  {
    outcome: "W",
    label: "WICKET",
    runsOffBat: 0,
    isWicket: true,
    shotZone: 0,
    commentary: "Cleaned up! Nipping back sharply to rattle off-stump and scatter the bails."
  }
];
const BUCKETS = [
  { value: "0-5", title: "0\u20135 runs", subtitle: "Tight bowling over" },
  { value: "6-10", title: "6\u201310 runs", subtitle: "Steady rotation" },
  { value: "11+", title: "11+ runs", subtitle: "Big hitting over" }
];
const SUGGESTED_QUESTIONS = [
  "Who is the top scorer?",
  "Who has the most wickets?",
  "What is the highest over?",
  "What is the weather at the stadium?",
  "Help"
];
function cacheSnapshot(matchId, payload) {
  try {
    localStorage.setItem(
      `krikbuzz_offline_${matchId}`,
      JSON.stringify({ ...payload, balls: payload.balls.slice(-60), savedAt: Date.now() })
    );
  } catch {
  }
}
function loadSnapshot(matchId) {
  try {
    const raw = localStorage.getItem(`krikbuzz_offline_${matchId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function clampWickets(w) {
  return Math.max(0, Math.min(10, w));
}
function getDeliveryLabel(ball) {
  const o = ball.outcome.toUpperCase();
  if (o === "W" || ball.isWicket) return "WICKET";
  if (o === "6") return "SIX";
  if (o === "4") return "FOUR";
  if (o === "WD" || ball.extraType === "wide") return "WIDE";
  if (o === "NB" || ball.extraType === "noball") return "NO BALL";
  if (o === "LB" || ball.extraType === "legbye") return "LEG BYE";
  if (o === "B" || ball.extraType === "bye") return "BYE";
  const r = Number(o);
  if (r === 0) return "DOT";
  if (r === 1) return "1 RUN";
  return `${r} RUNS`;
}
const BallBadge = ({
  outcome,
  size = "md"
}) => {
  const u = outcome.toUpperCase();
  let tone = "bg-slate-800/90 text-slate-200 border-white/10";
  let label = `${u} run`;
  if (u === "W") {
    tone = "bg-red-600 text-white border-red-400/50";
    label = "Wicket";
  } else if (u === "6") {
    tone = "bg-amber-500 text-slate-950 border-amber-300/60";
    label = "Six";
  } else if (u === "4") {
    tone = "bg-emerald-500 text-slate-950 border-emerald-300/60";
    label = "Four";
  } else if (u === "WD" || u === "NB") {
    tone = "bg-amber-500/20 text-amber-300 border-amber-400/35";
    label = u === "WD" ? "Wide" : "No ball";
  } else if (u === "LB" || u === "B") {
    tone = "bg-sky-500/20 text-sky-300 border-sky-400/35";
    label = u === "LB" ? "Leg bye" : "Bye";
  } else if (u === "0") {
    tone = "bg-slate-900 text-slate-400 border-white/10";
    label = "Dot ball";
  }
  const dim = size === "sm" ? "h-6 min-w-6 px-1 text-[11px] rounded-md" : size === "lg" ? "h-10 min-w-10 px-2 text-sm rounded-lg" : "h-8 min-w-8 px-1.5 text-xs rounded-lg";
  return <span
    role="img"
    aria-label={label}
    className={`inline-flex items-center justify-center border font-mono font-semibold tabular-nums shrink-0 ${dim} ${tone}`}
  >
      {u}
    </span>;
};
const ScoreStrip = ({ match, recentBalls, wsState }) => {
  const { score } = match;
  const safeWickets = clampWickets(score.wickets);
  const lastSix = recentBalls.filter((b) => b.innings === score.innings).slice(-6);
  return <section
    aria-label="Live broadcast scoreboard"
    className="bg-[#0c1329] border border-white/[0.08] rounded-2xl p-4 sm:p-6 space-y-4"
  >
      {
    /* Quiet metadata line */
  }
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-slate-100 font-semibold whitespace-nowrap">{match.title}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{match.series}</span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="hidden sm:inline truncate">{match.venue}</span>
        </div>
        <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
          <span className="inline-flex items-center gap-1.5 text-slate-200">
            <span
    aria-hidden="true"
    className={`h-2 w-2 rounded-full ${wsState === "live" ? "bg-emerald-400" : wsState === "offline" ? "bg-red-400" : "bg-amber-400"}`}
  />
            {wsState === "live" ? "LIVE" : wsState === "offline" ? "Offline Cached" : "Reconnecting..."}
          </span>
          <span aria-hidden="true">·</span>
          <span>{match.activeViewers} watching</span>
        </div>
      </div>

      {
    /* Main score + metrics grid */
  }
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-sm font-medium text-emerald-400 tracking-wide">
              {score.battingTeam} ({score.battingTeamCode})
            </span>
            <span className="text-xs text-slate-500">
              Innings {match.currentInnings} of 2
            </span>
            {match.status === "completed" && match.resultText && <span className="text-xs font-semibold text-amber-300">
                · {match.resultText}
              </span>}
            {match.status === "innings_break" && <span className="text-xs font-semibold text-amber-300">
                · Innings break · Target {score.runs + 1}
              </span>}
          </div>
          <div className="flex items-baseline gap-3">
            <h1 className="font-display font-bold text-5xl sm:text-6xl leading-none tracking-tight text-white tabular-nums">
              {score.runs}/{safeWickets}
            </h1>
            <span className="font-mono text-xl sm:text-2xl text-slate-300 tabular-nums">
              ({score.overs} ov)
            </span>
          </div>
        </div>

        {
    /* Stat cells */
  }
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-[#0a1022] border border-white/[0.06] rounded-xl px-3.5 py-2.5">
            <div className="text-slate-400">CRR</div>
            <div className="font-mono text-base font-semibold text-white tabular-nums mt-0.5">
              {score.runRate.toFixed(2)}
            </div>
          </div>
          <div className="bg-[#0a1022] border border-white/[0.06] rounded-xl px-3.5 py-2.5">
            <div className="text-slate-400">Extras</div>
            <div className="font-mono text-base font-semibold text-white tabular-nums mt-0.5">
              {score.extras.total}
            </div>
          </div>
          <div className="bg-[#0a1022] border border-white/[0.06] rounded-xl px-3.5 py-2.5">
            <div className="text-slate-400">Legal Balls</div>
            <div className="font-mono text-base font-semibold text-white tabular-nums mt-0.5">
              {score.legalBalls}
            </div>
          </div>
          <div className="bg-[#0a1022] border border-white/[0.06] rounded-xl px-3.5 py-2.5">
            <div className="text-slate-400">{score.target ? "Target" : "4s / 6s"}</div>
            <div className="font-mono text-base font-semibold text-white tabular-nums mt-0.5">
              {score.target ? score.target : `${score.fours} / ${score.sixes}`}
            </div>
          </div>
        </div>
      </div>

      {
    /* Last 6 balls strip */
  }
      <div className="pt-3.5 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto">
          <span className="text-xs text-slate-400 font-mono whitespace-nowrap mr-1">
            Last 6 balls
          </span>
          {lastSix.length === 0 ? <span className="text-xs text-slate-500">Awaiting first delivery</span> : lastSix.map((b) => <BallBadge key={b.seq} outcome={b.outcome} size="sm" />)}
        </div>
        <div className="text-xs font-mono text-slate-400 tabular-nums whitespace-nowrap">
          {score.target !== null && score.requiredRuns !== null && score.ballsRemaining !== null ? `Need ${score.requiredRuns} off ${score.ballsRemaining}b (RRR ${(score.requiredRunRate ?? 0).toFixed(2)})` : `Seq #${match.lastSeq}`}
        </div>
      </div>
    </section>;
};
const BASE_FIELDERS = [
  { id: "f1", name: "Slip", x: 548, y: 176 },
  { id: "f2", name: "Point", x: 500, y: 126 },
  { id: "f3", name: "Cover", x: 406, y: 118 },
  { id: "f4", name: "Extra Cover", x: 326, y: 140 },
  { id: "f5", name: "Mid-off", x: 326, y: 294 },
  { id: "f6", name: "Mid-on", x: 416, y: 310 },
  { id: "f7", name: "Square Leg", x: 508, y: 312 },
  { id: "f8", name: "Deep Long-on", x: 186, y: 310 },
  { id: "f9", name: "Deep Long-off", x: 204, y: 126 }
];
function targetForShot(zone, label) {
  const z = (zone ?? 2) % 8;
  const angles = [-155, -125, -75, -25, 25, 75, 130, 160];
  const rad = angles[z] * Math.PI / 180;
  if (label === "SIX") {
    return { x: 400 + Math.cos(rad) * 356, y: 220 + Math.sin(rad) * 198 };
  }
  if (label === "FOUR") {
    return { x: 400 + Math.cos(rad) * 324, y: 220 + Math.sin(rad) * 176 };
  }
  if (label === "1 RUN" || label === "2 RUNS" || label === "3 RUNS" || label === "LEG BYE" || label === "BYE") {
    return { x: 400 + Math.cos(rad) * 195, y: 220 + Math.sin(rad) * 116 };
  }
  if (label === "DOT") {
    return { x: 440, y: 226 };
  }
  if (label === "WIDE") {
    return { x: 518, y: 256 };
  }
  return { x: 488, y: 220 };
}
const PlayerSilhouette = ({
  gRef,
  leftLegRef,
  rightLegRef,
  armRef,
  batRef,
  x,
  y,
  jerseyColor,
  pantsColor,
  helmetColor,
  isBatter = false,
  isKeeper = false,
  isBowler = false
}) => {
  return <g ref={gRef} transform={`translate(${x}, ${y})`}>
      {
    /* Ground contact shadow */
  }
      <ellipse cx="0" cy="11.5" rx="8.5" ry="3.2" fill="rgba(0,0,0,0.44)" />
      {
    /* Striding legs */
  }
      <line
    ref={leftLegRef}
    x1="-2.5"
    y1="1"
    x2="-4"
    y2="11"
    stroke={pantsColor}
    strokeWidth="3.4"
    strokeLinecap="round"
  />
      <line
    ref={rightLegRef}
    x1="2.5"
    y1="1"
    x2="4"
    y2="11"
    stroke={pantsColor}
    strokeWidth="3.4"
    strokeLinecap="round"
  />
      {
    /* Jersey torso */
  }
      <path
    d={isKeeper ? "M -6 -7 L 6 -7 L 5 3 L -5 3 Z" : "M -5.2 -9 L 5.2 -9 L 4.4 2.2 L -4.4 2.2 Z"}
    fill={jerseyColor}
    stroke="rgba(255,255,255,0.28)"
    strokeWidth="0.9"
  />
      {
    /* Active arm (non-batters or keeper/bowler) */
  }
      {!isBatter && <line
    ref={armRef}
    x1={4}
    y1="-6"
    x2={isBowler ? 9 : isKeeper ? 7 : -7}
    y2={isBowler ? -13 : isKeeper ? -1 : -2}
    stroke={jerseyColor}
    strokeWidth="2.9"
    strokeLinecap="round"
  />}
      {
    /* Keeping gloves */
  }
      {isKeeper && <>
          <circle cx="-7.5" cy="-1" r="2.7" fill="#f59e0b" />
          <circle cx="7.5" cy="-1" r="2.7" fill="#f59e0b" />
        </>}
      {
    /* Batter arm + willow bat pivoting together from the shoulder/hands */
  }
      {isBatter && <g ref={batRef} transform="translate(-3.5, -5.5) rotate(8)">
          {
    /* Batting arms gripping handle */
  }
          <line x1="0" y1="0" x2="-1" y2="6.5" stroke={jerseyColor} strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="-1" cy="6.8" r="1.9" fill="#f8fafc" />
          {
    /* Handle */
  }
          <rect x="-2.1" y="6.2" width="2.2" height="5.5" fill="#0f172a" rx="0.7" />
          {
    /* Willow blade — bright contrast for unmistakable swing tracking */
  }
          <rect
    x="-3.6"
    y="10.8"
    width="5.2"
    height="14.2"
    fill="#facc15"
    stroke="#713f12"
    strokeWidth="0.85"
    rx="1.2"
  />
          <line x1="-1.2" y1="12" x2="-1.2" y2="23.5" stroke="#fef9c3" strokeWidth="0.9" strokeLinecap="round" opacity="0.8" />
        </g>}
      {
    /* Head + helmet/cap */
  }
      <circle cx="0" cy={isKeeper ? -11.5 : -13.5} r="4.2" fill="#e5b89b" />
      {helmetColor ? <>
          <path
    d={isKeeper ? "M -4.5 -11.5 A 4.5 4.5 0 0 1 4.5 -11.5 Z" : "M -4.6 -13.5 A 4.6 4.6 0 0 1 4.6 -13.5 Z"}
    fill={helmetColor}
  />
          {isBatter && <path d="M -4.2 -12.6 L 1.2 -11.3" stroke="#cbd5e1" strokeWidth="1.1" strokeLinecap="round" />}
        </> : <path d="M -4 -14.5 A 4.2 4.2 0 0 1 4 -14.5 L 6.5 -14 Z" fill={jerseyColor} />}
    </g>;
};
const CricketGround = ({ latestBall, score, battingColor, bowlingColor, battingTeam, bowlingTeam }) => {
  const [paused, setPaused] = useState(false);
  const [autoDemo, setAutoDemo] = useState(true);
  const [demoIdx, setDemoIdx] = useState(0);
  const bowlerRef = useRef(null);
  const bowlerLLeg = useRef(null);
  const bowlerRLeg = useRef(null);
  const bowlerArm = useRef(null);
  const keeperRef = useRef(null);
  const strikerRef = useRef(null);
  const strikerLLeg = useRef(null);
  const strikerRLeg = useRef(null);
  const strikerBat = useRef(null);
  const nonStrikerRef = useRef(null);
  const nonStrikerLLeg = useRef(null);
  const nonStrikerRLeg = useRef(null);
  const nonStrikerBat = useRef(null);
  const fielderRefs = useRef([]);
  const fielderLLegs = useRef([]);
  const fielderRLegs = useRef([]);
  const ballRef = useRef(null);
  const ballGlowRef = useRef(null);
  const ballShadowRef = useRef(null);
  const tracerRef = useRef(null);
  const trailSolidRef = useRef(null);
  const bounceRingRef = useRef(null);
  const impactRingRef = useRef(null);
  const stumpBurstRef = useRef(null);
  const bail1Ref = useRef(null);
  const bail2Ref = useRef(null);
  const ropeRef = useRef(null);
  const cycleStartRef = useRef(performance.now());
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const autoDemoRef = useRef(autoDemo);
  autoDemoRef.current = autoDemo;
  const hasLiveBallRef = useRef(Boolean(latestBall));
  hasLiveBallRef.current = Boolean(latestBall);
  const activeDelivery = useMemo(() => {
    if (latestBall) {
      return {
        key: `live-${latestBall.seq}`,
        outcome: latestBall.outcome,
        label: getDeliveryLabel(latestBall),
        shotZone: latestBall.shotZone,
        commentary: latestBall.commentary,
        batsman: latestBall.batsman,
        bowler: latestBall.bowler,
        displayOver: latestBall.displayOver
      };
    }
    if (autoDemo) {
      const item = DEMO_SEQUENCE[demoIdx % DEMO_SEQUENCE.length];
      return {
        key: `demo-${demoIdx}`,
        outcome: item.outcome,
        label: item.label,
        shotZone: item.shotZone,
        commentary: item.commentary,
        batsman: "Striker",
        bowler: "Bowler",
        displayOver: score.overs
      };
    }
    return {
      key: "idle",
      outcome: "0",
      label: "DOT",
      shotZone: 2,
      commentary: "Match underway \u2014 watching live ball-by-ball action.",
      batsman: "Striker",
      bowler: "Bowler",
      displayOver: score.overs
    };
  }, [autoDemo, demoIdx, latestBall, score.overs]);
  const activeDeliveryRef = useRef(activeDelivery);
  activeDeliveryRef.current = activeDelivery;
  useEffect(() => {
    cycleStartRef.current = performance.now();
  }, [activeDelivery.key]);
  useEffect(() => {
    let rafId = 0;
    const CYCLE_MS = 2350;
    let lastNow = performance.now();
    let elapsed = 0;
    const T_RELEASE = 0.28;
    const T_BOUNCE = 0.43;
    const T_HIT = 0.5;
    const easeOutCubic = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
    const easeInOutSine = (x) => -(Math.cos(Math.PI * Math.max(0, Math.min(1, x))) - 1) / 2;
    const frame = (now) => {
      const dt = Math.min(80, now - lastNow);
      lastNow = now;
      if (!pausedRef.current) {
        elapsed += dt;
      }
      const d = activeDeliveryRef.current;
      const sinceCycle = now - cycleStartRef.current;
      const p = pausedRef.current ? Math.min(0.62, elapsed % CYCLE_MS / CYCLE_MS) : !autoDemoRef.current && hasLiveBallRef.current ? Math.min(0.99, sinceCycle / CYCLE_MS) : sinceCycle % CYCLE_MS / CYCLE_MS;
      if (!pausedRef.current && autoDemoRef.current && !hasLiveBallRef.current && sinceCycle >= CYCLE_MS) {
        cycleStartRef.current = now;
        setDemoIdx((prev) => (prev + 1) % DEMO_SEQUENCE.length);
      }
      const target = targetForShot(d.shotZone, d.label);
      const isRun = d.label === "1 RUN" || d.label === "2 RUNS" || d.label === "3 RUNS" || d.label === "LEG BYE" || d.label === "BYE";
      const isSix = d.label === "SIX";
      const isFour = d.label === "FOUR";
      const isWicket = d.label === "WICKET";
      const isWide = d.label === "WIDE";
      const isNoBall = d.label === "NO BALL";
      const isBigHit = isSix || isFour;
      const runCount = d.label === "2 RUNS" ? 2 : d.label === "3 RUNS" ? 3 : 1;
      const HIT_X = 466;
      const HIT_Y = 221;
      const BOUNCE_X = 420;
      const BOUNCE_Y = isWide ? 236 : 223;
      const RELEASE_X = 318;
      const RELEASE_Y = 207;
      let chaserIdx = 0;
      let bestDist = Infinity;
      BASE_FIELDERS.forEach((f, idx) => {
        const dist = Math.hypot(f.x - target.x, f.y - target.y);
        if (dist < bestDist) {
          bestDist = dist;
          chaserIdx = idx;
        }
      });
      let bowlerX = 236;
      let bowlerY = 220;
      let bowlerStride = 0;
      let armAngle = -20;
      if (p < T_RELEASE) {
        const t = p / T_RELEASE;
        bowlerX = 232 + easeInOutSine(t) * 80;
        bowlerStride = Math.sin(t * Math.PI * 5) * 6;
        armAngle = t < 0.7 ? -20 - t * 90 : -83 + (t - 0.7) / 0.3 * 83;
        if (t > 0.85) bowlerY = 220 - Math.sin((t - 0.85) / 0.15 * Math.PI) * 5;
      } else if (p < T_HIT) {
        const t = (p - T_RELEASE) / (T_HIT - T_RELEASE);
        bowlerX = 312 + easeOutCubic(t) * 20;
        bowlerStride = Math.sin(t * Math.PI * 2) * 4;
        armAngle = t * 128;
      } else {
        const t = (p - T_HIT) / (1 - T_HIT);
        bowlerX = 332 - easeInOutSine(t) * 100;
        bowlerStride = Math.sin(t * Math.PI * 4) * (2.5 * (1 - t));
        armAngle = 128 - t * 148;
      }
      bowlerRef.current?.setAttribute("transform", `translate(${bowlerX.toFixed(1)}, ${bowlerY.toFixed(1)})`);
      bowlerLLeg.current?.setAttribute("x2", (-3.5 + bowlerStride).toFixed(1));
      bowlerRLeg.current?.setAttribute("x2", (3.5 - bowlerStride).toFixed(1));
      if (bowlerArm.current) {
        const rad = (armAngle - 90) * Math.PI / 180;
        bowlerArm.current.setAttribute("x2", (4 + Math.cos(rad) * 11).toFixed(1));
        bowlerArm.current.setAttribute("y2", (-6 + Math.sin(rad) * 11).toFixed(1));
      }
      const keeperShiftY = p > T_RELEASE && p < 0.74 ? isWide ? Math.sin(Math.min(1, (p - T_RELEASE) / 0.25) * (Math.PI / 2)) * 28 : Math.sin(p * Math.PI) * 4 : 0;
      const keeperX = p > T_HIT && p < 0.78 && !isBigHit && !isRun ? 512 : 522;
      keeperRef.current?.setAttribute("transform", `translate(${keeperX}, ${(220 + keeperShiftY).toFixed(1)})`);
      let strikerX = 472;
      let strikerY = 224;
      let strikerL = -3.8;
      let strikerR = 3.8;
      let batDeg = 10;
      if (p < T_RELEASE) {
        const t = p / T_RELEASE;
        batDeg = 10 - easeInOutSine(t) * 34;
        strikerL = -3.5 - t * 1.2;
        strikerR = 3.5 + t * 0.8;
      } else if (p < T_HIT) {
        const t = (p - T_RELEASE) / (T_HIT - T_RELEASE);
        if (t < 0.45) {
          const lt = t / 0.45;
          batDeg = -24 - easeOutCubic(lt) * 30;
          strikerX = 472 - lt * 1.5;
          strikerL = -4.7 - lt * 2.2;
          strikerR = 4.3 + lt * 1;
        } else {
          const st = (t - 0.45) / 0.55;
          if (isWicket) {
            batDeg = -54 + st * 30;
          } else if (isWide) {
            batDeg = -54 + st * 58;
          } else {
            batDeg = -54 + st * st * 54;
          }
          strikerX = 470.5 - st * 4.5;
          strikerL = -6.9 - st * 2.6;
          strikerR = 5.3 + st * 1.4;
        }
      } else if (isWicket) {
        const t = (p - T_HIT) / (1 - T_HIT);
        batDeg = -24 + easeOutCubic(Math.min(1, t * 2.2)) * 52;
        strikerX = 466 + Math.min(1, t * 2) * 8;
        strikerL = -6;
        strikerR = 5;
      } else if (isBigHit || isNoBall) {
        const t = (p - T_HIT) / (1 - T_HIT);
        const swing = easeOutCubic(Math.min(1, t * 3.4));
        batDeg = isSix ? swing * 128 : swing * 112;
        if (t > 0.65) {
          const rt = (t - 0.65) / 0.35;
          batDeg -= rt * (isSix ? 65 : 55);
        }
        strikerX = 466 - Math.sin(Math.min(1, t * 2.4) * Math.PI) * 5;
        strikerL = -9.5 + t * 4;
        strikerR = 6.7 - t * 2.5;
      } else if (isRun) {
        const t = (p - T_HIT) / (1 - T_HIT);
        if (t < 0.22) {
          batDeg = easeOutCubic(t / 0.22) * 90;
          strikerX = 466 - t * 18;
          strikerL = -8.5;
          strikerR = 6;
        } else {
          const rt = Math.min(1, (t - 0.22) / 0.66);
          const prog = runCount === 2 ? Math.sin(rt * Math.PI) : rt;
          strikerX = 462 - prog * 130;
          const runPhase = rt * Math.PI * (runCount === 2 ? 9 : 6);
          strikerL = -2 + Math.sin(runPhase) * 6.5;
          strikerR = 2 - Math.sin(runPhase) * 6.5;
          batDeg = 35 + Math.sin(runPhase) * 14;
        }
      } else if (isWide) {
        const t = (p - T_HIT) / (1 - T_HIT);
        batDeg = 4 + Math.sin(t * Math.PI) * 16;
        strikerX = 472;
        strikerL = -4;
        strikerR = 4;
      } else {
        const t = (p - T_HIT) / (1 - T_HIT);
        batDeg = t < 0.35 ? easeOutCubic(t / 0.35) * 30 : 30 - (t - 0.35) / 0.65 * 20;
        strikerX = 466 + t * 6;
        strikerL = -8.5 + t * 4.5;
        strikerR = 6 - t * 2;
      }
      strikerRef.current?.setAttribute("transform", `translate(${strikerX.toFixed(1)}, ${strikerY})`);
      strikerLLeg.current?.setAttribute("x2", strikerL.toFixed(1));
      strikerRLeg.current?.setAttribute("x2", strikerR.toFixed(1));
      strikerBat.current?.setAttribute("transform", `translate(-3.5, -5.5) rotate(${batDeg.toFixed(1)})`);
      let nsX = 328;
      let nsL = -3.8;
      let nsR = 3.8;
      let nsBatDeg = 12;
      if (p >= 0.16 && p < T_HIT) {
        const bt = (p - 0.16) / (T_HIT - 0.16);
        nsX = 328 + bt * 20;
        const walk = Math.sin(bt * Math.PI * 3) * 3.5;
        nsL = -3.5 + walk;
        nsR = 3.5 - walk;
      } else if (p >= T_HIT && isRun) {
        const t = (p - T_HIT) / (1 - T_HIT);
        const rt = Math.min(1, Math.max(0, (t - 0.08) / 0.72));
        const prog = runCount === 2 ? Math.sin(rt * Math.PI) : rt;
        nsX = 348 + prog * 124;
        const runPhase = rt * Math.PI * (runCount === 2 ? 9 : 6);
        nsL = -2 + Math.sin(runPhase) * 6.5;
        nsR = 2 - Math.sin(runPhase) * 6.5;
        nsBatDeg = -28 - Math.sin(runPhase) * 12;
      } else if (p >= T_HIT) {
        const rt = (p - T_HIT) / (1 - T_HIT);
        nsX = 348 - rt * 20;
        nsL = -3.5;
        nsR = 3.5;
      }
      nonStrikerRef.current?.setAttribute("transform", `translate(${nsX.toFixed(1)}, 209)`);
      nonStrikerLLeg.current?.setAttribute("x2", nsL.toFixed(1));
      nonStrikerRLeg.current?.setAttribute("x2", nsR.toFixed(1));
      nonStrikerBat.current?.setAttribute("transform", `translate(-3.5, -5.5) rotate(${nsBatDeg.toFixed(1)})`);
      BASE_FIELDERS.forEach((f, idx) => {
        const g = fielderRefs.current[idx];
        if (!g) return;
        const patrolX = Math.sin(elapsed * 14e-4 + idx * 1.1) * 4;
        const patrolY = Math.cos(elapsed * 12e-4 + idx * 0.9) * 3;
        let fx = f.x + patrolX;
        let fy = f.y + patrolY;
        let legSwing = 0;
        if (idx === chaserIdx && p >= T_HIT + 0.03 && (isRun || isFour || isSix || d.label === "DOT")) {
          const ct = Math.min(1, (p - (T_HIT + 0.03)) / 0.42);
          const chaseStrength = isSix ? 0.48 : isFour ? 0.78 : isRun ? 0.92 : 0.35;
          const clampedTargetX = Math.max(92, Math.min(708, target.x));
          const clampedTargetY = Math.max(66, Math.min(374, target.y));
          fx = f.x + (clampedTargetX - f.x) * easeOutCubic(ct) * chaseStrength;
          fy = f.y + (clampedTargetY - f.y) * easeOutCubic(ct) * chaseStrength;
          legSwing = Math.sin(ct * Math.PI * 8) * (5.2 * (1 - ct * 0.4));
        }
        g.setAttribute("transform", `translate(${fx.toFixed(1)}, ${fy.toFixed(1)})`);
        fielderLLegs.current[idx]?.setAttribute("x2", (-3.5 + legSwing).toFixed(1));
        fielderRLegs.current[idx]?.setAttribute("x2", (3.5 - legSwing).toFixed(1));
      });
      let bx = RELEASE_X;
      let by = RELEASE_Y;
      let bRadius = 4.6;
      let shX = RELEASE_X;
      let shY = 228;
      let traceD = "";
      let solidD = "";
      let traceColor = "#f8fafc";
      let glowOpacity = "0.35";
      let ballHitRope = false;
      if (p < T_RELEASE) {
        const rad = (armAngle - 90) * Math.PI / 180;
        bx = bowlerX + 4 + Math.cos(rad) * 11;
        by = bowlerY - 6 + Math.sin(rad) * 11;
        shX = bx;
        shY = 230;
        glowOpacity = "0.2";
      } else if (p < T_BOUNCE) {
        const t = (p - T_RELEASE) / (T_BOUNCE - T_RELEASE);
        bx = RELEASE_X + (BOUNCE_X - RELEASE_X) * t;
        const linearY = RELEASE_Y + (BOUNCE_Y - RELEASE_Y) * t;
        const arcLift = Math.sin(t * Math.PI) * -14;
        by = linearY + arcLift;
        shX = bx;
        shY = 223 + t * (BOUNCE_Y - 223);
        traceD = `M ${RELEASE_X} ${RELEASE_Y} Q ${(RELEASE_X + bx) / 2} ${Math.min(RELEASE_Y, by) - 10} ${bx.toFixed(1)} ${by.toFixed(1)}`;
        solidD = traceD;
        traceColor = "#fef3c7";
        glowOpacity = "0.45";
      } else if (p < T_HIT) {
        const t = (p - T_BOUNCE) / (T_HIT - T_BOUNCE);
        const endX = isWide ? 514 : isWicket ? 482 : HIT_X;
        const endY = isWide ? 248 : isWicket ? 220 : HIT_Y;
        bx = BOUNCE_X + (endX - BOUNCE_X) * t;
        const linearY = BOUNCE_Y + (endY - BOUNCE_Y) * t;
        const bounceHop = Math.sin(t * Math.PI) * -10;
        by = linearY + bounceHop;
        shX = bx;
        shY = BOUNCE_Y + t * 2;
        traceD = `M ${RELEASE_X} ${RELEASE_Y} L ${BOUNCE_X} ${BOUNCE_Y} L ${bx.toFixed(1)} ${by.toFixed(1)}`;
        solidD = `M ${BOUNCE_X} ${BOUNCE_Y} L ${bx.toFixed(1)} ${by.toFixed(1)}`;
        traceColor = isWide ? "#fbbf24" : "#ffffff";
        glowOpacity = "0.55";
      } else {
        const t = (p - T_HIT) / (1 - T_HIT);
        const sx = isWide ? 514 : HIT_X;
        const sy = isWide ? 248 : HIT_Y;
        if (isSix) {
          const prog = easeOutCubic(Math.min(1, t * 1.12));
          bx = sx + (target.x - sx) * prog;
          const groundY = sy + (target.y - sy) * prog;
          const loft = Math.sin(prog * Math.PI) * 86;
          by = groundY - loft;
          shX = bx;
          shY = groundY + 4;
          bRadius = 4.6 + Math.sin(prog * Math.PI) * 5.2;
          traceColor = "#f59e0b";
          const ctrlX = (sx + bx) / 2;
          const ctrlY = Math.min(sy, by) - 48;
          traceD = `M ${sx} ${sy} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
          solidD = traceD;
          glowOpacity = "0.8";
          ballHitRope = prog >= 0.78;
        } else if (isFour) {
          const prog = easeOutCubic(Math.min(1, t * 1.2));
          bx = sx + (target.x - sx) * prog;
          const baseY = sy + (target.y - sy) * prog;
          const hops = Math.abs(Math.sin(prog * Math.PI * 3.5)) * (1 - prog) * 14;
          by = baseY - hops;
          shX = bx;
          shY = baseY + 4;
          bRadius = 4.7;
          traceColor = "#10b981";
          traceD = `M ${sx} ${sy} L ${bx.toFixed(1)} ${baseY.toFixed(1)}`;
          solidD = traceD;
          glowOpacity = "0.7";
          ballHitRope = prog >= 0.86;
        } else if (isWicket) {
          const wt = Math.min(1, t * 3.6);
          bx = 482 + wt * 14;
          by = 220 - Math.sin(wt * Math.PI) * 12;
          shX = bx;
          shY = 226;
          bRadius = 4.8;
          traceColor = "#ef4444";
          traceD = `M ${BOUNCE_X} ${BOUNCE_Y} L ${bx.toFixed(1)} ${by.toFixed(1)}`;
          solidD = traceD;
          glowOpacity = "0.75";
        } else if (isWide) {
          bx = 514 + Math.min(1, t * 2) * 8;
          by = 248;
          shX = bx;
          shY = 254;
          traceColor = "#fbbf24";
          traceD = `M ${BOUNCE_X} ${BOUNCE_Y} L ${bx.toFixed(1)} ${by.toFixed(1)}`;
          solidD = traceD;
          glowOpacity = "0.45";
        } else if (isRun || isNoBall) {
          const prog = easeOutCubic(Math.min(1, t * 1.15));
          const tx = isRun ? target.x : 400 + (target.x - 400) * 0.7;
          const ty = isRun ? target.y : 220 + (target.y - 220) * 0.7;
          bx = sx + (tx - sx) * prog;
          const baseY = sy + (ty - sy) * prog;
          const bounce = Math.abs(Math.sin(prog * Math.PI * 2.5)) * (1 - prog) * 18;
          by = baseY - bounce;
          shX = bx;
          shY = baseY + 4;
          traceColor = isNoBall ? "#fbbf24" : "#38bdf8";
          traceD = `M ${sx} ${sy} L ${bx.toFixed(1)} ${baseY.toFixed(1)}`;
          solidD = traceD;
          glowOpacity = "0.58";
        } else {
          const prog = easeOutCubic(Math.min(1, t * 2.2));
          bx = sx - prog * 48;
          by = sy + Math.sin(prog * Math.PI) * -6 + prog * 4;
          shX = bx;
          shY = sy + 6;
          traceColor = "#cbd5e1";
          traceD = `M ${sx} ${sy} L ${bx.toFixed(1)} ${by.toFixed(1)}`;
          solidD = traceD;
          glowOpacity = "0.35";
        }
      }
      if (ballRef.current) {
        ballRef.current.setAttribute("cx", bx.toFixed(1));
        ballRef.current.setAttribute("cy", by.toFixed(1));
        ballRef.current.setAttribute("r", bRadius.toFixed(1));
      }
      if (ballGlowRef.current) {
        ballGlowRef.current.setAttribute("cx", bx.toFixed(1));
        ballGlowRef.current.setAttribute("cy", by.toFixed(1));
        ballGlowRef.current.setAttribute("r", (bRadius * 2.1).toFixed(1));
        ballGlowRef.current.setAttribute("fill", traceColor);
        ballGlowRef.current.setAttribute("opacity", glowOpacity);
      }
      if (ballShadowRef.current) {
        ballShadowRef.current.setAttribute("cx", shX.toFixed(1));
        ballShadowRef.current.setAttribute("cy", shY.toFixed(1));
        ballShadowRef.current.setAttribute("rx", (isSix && p >= T_HIT ? 6.4 : 4).toFixed(1));
      }
      if (tracerRef.current) {
        tracerRef.current.setAttribute("d", traceD);
        tracerRef.current.setAttribute("stroke", traceColor);
        tracerRef.current.setAttribute("stroke-opacity", traceD ? "0.6" : "0");
      }
      if (trailSolidRef.current) {
        trailSolidRef.current.setAttribute("d", solidD);
        trailSolidRef.current.setAttribute("stroke", traceColor);
        trailSolidRef.current.setAttribute("stroke-opacity", solidD ? "0.88" : "0");
        trailSolidRef.current.setAttribute("stroke-width", isSix ? "3.4" : isFour ? "2.8" : "2");
      }
      if (bounceRingRef.current) {
        if (p >= T_BOUNCE && p < T_BOUNCE + 0.16) {
          const bt = (p - T_BOUNCE) / 0.16;
          bounceRingRef.current.setAttribute("cx", String(BOUNCE_X));
          bounceRingRef.current.setAttribute("cy", String(BOUNCE_Y + 2));
          bounceRingRef.current.setAttribute("rx", (4 + bt * 15).toFixed(1));
          bounceRingRef.current.setAttribute("ry", (2 + bt * 6.5).toFixed(1));
          bounceRingRef.current.setAttribute("opacity", ((1 - bt) * 0.72).toFixed(2));
        } else {
          bounceRingRef.current.setAttribute("opacity", "0");
        }
      }
      if (impactRingRef.current) {
        if (!isWicket && !isWide && p >= T_HIT && p < T_HIT + 0.16) {
          const it = (p - T_HIT) / 0.16;
          impactRingRef.current.setAttribute("cx", String(HIT_X));
          impactRingRef.current.setAttribute("cy", String(HIT_Y));
          impactRingRef.current.setAttribute("r", (5 + it * (isBigHit ? 26 : 16)).toFixed(1));
          impactRingRef.current.setAttribute("stroke", isSix ? "#fbbf24" : isFour ? "#34d399" : "#ffffff");
          impactRingRef.current.setAttribute("opacity", ((1 - it) * 0.95).toFixed(2));
        } else {
          impactRingRef.current.setAttribute("opacity", "0");
        }
      }
      if (stumpBurstRef.current && bail1Ref.current && bail2Ref.current) {
        if (isWicket && p >= T_HIT) {
          const wt = Math.min(1, (p - T_HIT) / 0.36);
          stumpBurstRef.current.setAttribute("r", (6 + wt * 32).toFixed(1));
          stumpBurstRef.current.setAttribute("opacity", String((1 - wt) * 0.9));
          const grav = wt * wt * 30;
          bail1Ref.current.setAttribute(
            "transform",
            `translate(${(wt * 22).toFixed(1)}, ${(-wt * 28 + grav).toFixed(1)}) rotate(${(wt * 260).toFixed(1)} 488 210)`
          );
          bail2Ref.current.setAttribute(
            "transform",
            `translate(${(wt * 28).toFixed(1)}, ${(-wt * 20 + grav).toFixed(1)}) rotate(${(-wt * 220).toFixed(1)} 488 228)`
          );
        } else {
          stumpBurstRef.current.setAttribute("opacity", "0");
          bail1Ref.current.setAttribute("transform", "");
          bail2Ref.current.setAttribute("transform", "");
        }
      }
      if (ropeRef.current) {
        if (ballHitRope && isFour) {
          ropeRef.current.setAttribute("stroke", "#10b981");
          ropeRef.current.setAttribute("stroke-width", "3.8");
        } else if (ballHitRope && isSix) {
          ropeRef.current.setAttribute("stroke", "#f59e0b");
          ropeRef.current.setAttribute("stroke-width", "4.2");
        } else {
          ropeRef.current.setAttribute("stroke", "rgba(241,245,249,0.72)");
          ropeRef.current.setAttribute("stroke-width", "2");
        }
      }
      rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);
  const badgeTone = activeDelivery.label === "WICKET" ? "bg-red-600 text-white" : activeDelivery.label === "SIX" ? "bg-amber-500 text-slate-950" : activeDelivery.label === "FOUR" ? "bg-emerald-500 text-slate-950" : "bg-slate-800 text-slate-200";
  return <section
    aria-label="Interactive live cricket ground"
    className="bg-[#0c1329] border border-white/[0.08] rounded-2xl overflow-hidden"
  >
      {
    /* Ground Toolbar */
  }
      <div className="px-4 sm:px-5 py-3 border-b border-white/[0.07] bg-[#0a1022] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs">
          <h2 className="text-sm font-semibold text-white">Live Ground</h2>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span className="text-slate-400 font-mono">11 Fielders · 2 Batters</span>
        </div>
        <div className="flex items-center gap-2">
          <button
    type="button"
    onClick={() => setAutoDemo((v) => !v)}
    className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${autoDemo ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-300" : "bg-[#0c1329] border-white/[0.1] text-slate-300 hover:text-white"}`}
  >
            {autoDemo ? "Auto Demo: On" : "Auto Demo: Off"}
          </button>
          <button
    type="button"
    onClick={() => setPaused((v) => !v)}
    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold border border-white/[0.1] bg-[#0c1329] text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
  >
            {paused ? <>
                <Play className="w-3.5 h-3.5" aria-hidden="true" /> Resume
              </> : <>
                <Pause className="w-3.5 h-3.5" aria-hidden="true" /> Pause
              </>}
          </button>
        </div>
      </div>

      {
    /* SVG Stadium */
  }
      <div className="relative bg-[#070d1c]">
        <svg
    viewBox="0 0 800 440"
    className="w-full h-auto block select-none"
    role="img"
    aria-label={`Animated cricket field showing ${battingTeam} batting and ${bowlingTeam} fielding with 11 fielders and 2 batters`}
  >
          <defs>
            <radialGradient id="turfGrad" cx="50%" cy="50%" r="55%">
              <stop offset="0%" stopColor="#1c6e44" />
              <stop offset="68%" stopColor="#145334" />
              <stop offset="100%" stopColor="#0d3a24" />
            </radialGradient>
            <linearGradient id="pitchGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#cbb086" />
              <stop offset="50%" stopColor="#d8bf96" />
              <stop offset="100%" stopColor="#bfa276" />
            </linearGradient>
            <pattern id="mowStripes" width="38" height="440" patternUnits="userSpaceOnUse">
              <rect width="19" height="440" fill="rgba(255,255,255,0.035)" />
            </pattern>
            <radialGradient id="floodlight" cx="50%" cy="0%" r="70%">
              <stop offset="0%" stopColor="rgba(56,189,248,0.12)" />
              <stop offset="100%" stopColor="rgba(7,11,25,0)" />
            </radialGradient>
          </defs>

          {
    /* Stadium bowl */
  }
          <rect width="800" height="440" fill="#070d1c" />
          <ellipse cx="400" cy="220" rx="372" ry="206" fill="#0b1629" stroke="rgba(148,163,184,0.14)" strokeWidth="2" />
          <rect width="800" height="440" fill="url(#floodlight)" />

          {
    /* Outfield turf + mowing stripes */
  }
          <ellipse cx="400" cy="220" rx="344" ry="188" fill="url(#turfGrad)" />
          <ellipse cx="400" cy="220" rx="344" ry="188" fill="url(#mowStripes)" />

          {
    /* Boundary rope */
  }
          <ellipse
    ref={ropeRef}
    cx="400"
    cy="220"
    rx="326"
    ry="172"
    fill="none"
    stroke="rgba(241,245,249,0.72)"
    strokeWidth="2"
  />

          {
    /* 30-yard dashed circle */
  }
          <ellipse
    cx="400"
    cy="220"
    rx="178"
    ry="104"
    fill="none"
    stroke="rgba(248,250,252,0.42)"
    strokeWidth="1.5"
    strokeDasharray="6 6"
  />

          {
    /* Central Pitch Strip */
  }
          <rect x="304" y="200" width="192" height="40" rx="3" fill="url(#pitchGrad)" stroke="rgba(120,90,48,0.45)" strokeWidth="1" />
          {
    /* Bowling & popping creases */
  }
          <line x1="312" y1="203" x2="312" y2="237" stroke="#f8fafc" strokeWidth="1.4" />
          <line x1="326" y1="200" x2="326" y2="240" stroke="#f8fafc" strokeWidth="1.5" />
          <line x1="488" y1="203" x2="488" y2="237" stroke="#f8fafc" strokeWidth="1.4" />
          <line x1="474" y1="200" x2="474" y2="240" stroke="#f8fafc" strokeWidth="1.5" />

          {
    /* Bowler-end stumps */
  }
          <g fill="#f8fafc" stroke="#334155" strokeWidth="0.6">
            <rect x="309.5" y="211" width="2.2" height="3.2" />
            <rect x="309.5" y="218.4" width="2.2" height="3.2" />
            <rect x="309.5" y="225.8" width="2.2" height="3.2" />
          </g>

          {
    /* Striker-end stumps + animated bails */
  }
          <g fill="#f8fafc" stroke="#334155" strokeWidth="0.6">
            <rect x="488" y="211" width="2.4" height="3.2" />
            <rect x="488" y="218.4" width="2.4" height="3.2" />
            <rect x="488" y="225.8" width="2.4" height="3.2" />
          </g>
          <line ref={bail1Ref} x1="488" y1="210" x2="490.5" y2="218" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" />
          <line ref={bail2Ref} x1="488" y1="220" x2="490.5" y2="228" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" />
          <circle ref={stumpBurstRef} cx="489" cy="220" r="8" fill="none" stroke="#ef4444" strokeWidth="2.5" opacity="0" />

          {
    /* Pitch bounce ripple & ball trajectory trails */
  }
          <ellipse ref={bounceRingRef} cx="420" cy="225" rx="8" ry="3.5" fill="none" stroke="#fef3c7" strokeWidth="2" opacity="0" />
          <path ref={tracerRef} d="" fill="none" stroke="#10b981" strokeWidth="2.4" strokeDasharray="5 4" strokeLinecap="round" strokeOpacity="0" />
          <path ref={trailSolidRef} d="" fill="none" stroke="#10b981" strokeWidth="2.6" strokeLinecap="round" strokeOpacity="0" />

          {
    /* 9 Fielders */
  }
          {BASE_FIELDERS.map((f, idx) => <PlayerSilhouette
    key={f.id}
    gRef={(el) => {
      fielderRefs.current[idx] = el;
    }}
    leftLegRef={(el) => {
      fielderLLegs.current[idx] = el;
    }}
    rightLegRef={(el) => {
      fielderRLegs.current[idx] = el;
    }}
    x={f.x}
    y={f.y}
    jerseyColor={bowlingColor}
    pantsColor="#1e293b"
  />)}

          {
    /* 1 Bowler */
  }
          <PlayerSilhouette
    gRef={(el) => {
      bowlerRef.current = el;
    }}
    leftLegRef={(el) => {
      bowlerLLeg.current = el;
    }}
    rightLegRef={(el) => {
      bowlerRLeg.current = el;
    }}
    armRef={(el) => {
      bowlerArm.current = el;
    }}
    x={236}
    y={220}
    jerseyColor={bowlingColor}
    pantsColor="#1e293b"
    isBowler
  />

          {
    /* 1 Wicketkeeper */
  }
          <PlayerSilhouette
    gRef={(el) => {
      keeperRef.current = el;
    }}
    x={522}
    y={220}
    jerseyColor={bowlingColor}
    pantsColor="#1e293b"
    helmetColor="#0f172a"
    isKeeper
  />

          {
    /* 2 Batters (Non-striker + Striker) */
  }
          <PlayerSilhouette
    gRef={(el) => {
      nonStrikerRef.current = el;
    }}
    leftLegRef={(el) => {
      nonStrikerLLeg.current = el;
    }}
    rightLegRef={(el) => {
      nonStrikerRLeg.current = el;
    }}
    batRef={(el) => {
      nonStrikerBat.current = el;
    }}
    x={328}
    y={209}
    jerseyColor={battingColor}
    pantsColor="#e2e8f0"
    helmetColor="#0f172a"
    isBatter
  />
          <PlayerSilhouette
    gRef={(el) => {
      strikerRef.current = el;
    }}
    leftLegRef={(el) => {
      strikerLLeg.current = el;
    }}
    rightLegRef={(el) => {
      strikerRLeg.current = el;
    }}
    batRef={(el) => {
      strikerBat.current = el;
    }}
    x={472}
    y={224}
    jerseyColor={battingColor}
    pantsColor="#e2e8f0"
    helmetColor="#0f172a"
    isBatter
  />

          {
    /* Bat-ball contact flash ring */
  }
          <circle ref={impactRingRef} cx="466" cy="221" r="6" fill="none" stroke="#ffffff" strokeWidth="2.8" opacity="0" />

          {
    /* Cricket ball shadow + glow halo + crimson ball */
  }
          <ellipse ref={ballShadowRef} cx="318" cy="228" rx="4" ry="1.9" fill="rgba(0,0,0,0.48)" />
          <circle ref={ballGlowRef} cx="318" cy="207" r="9" fill="#fef3c7" opacity="0.3" />
          <circle ref={ballRef} cx="318" cy="207" r="4.6" fill="#ef4444" stroke="#ffffff" strokeWidth="1.2" />
        </svg>
      </div>

      {
    /* Synced Delivery Banner & Commentary */
  }
      <div className="px-4 sm:px-5 py-3.5 border-t border-white/[0.07] bg-[#0a1022] flex items-start gap-3">
        <span className={`px-2.5 py-1 rounded-md font-mono text-xs font-bold shrink-0 ${badgeTone}`}>
          {activeDelivery.label}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>
              <strong className="text-slate-200 font-semibold">{activeDelivery.bowler}</strong>
              {" "}to{" "}
              <strong className="text-slate-200 font-semibold">{activeDelivery.batsman}</strong>
            </span>
            <span className="font-mono tabular-nums text-slate-300">
              {score.battingTeamCode} {score.runs}/{clampWickets(score.wickets)} ({activeDelivery.displayOver} ov)
            </span>
          </div>
          <p className="text-sm text-slate-100 leading-snug mt-0.5">
            {activeDelivery.commentary}
          </p>
        </div>
      </div>
    </section>;
};
const AuthModal = ({ open, onClose, onAuthenticated }) => {
  const [tab, setTab] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [adminClaimOpen, setAdminClaimOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!open) return;
    setError(null);
    api.getAuthStatus().then((res) => setAdminClaimOpen(res.adminClaimOpen)).catch(() => setAdminClaimOpen(false));
  }, [open]);
  if (!open) return null;
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = tab === "login" ? await api.login(email, password) : tab === "signup" ? await api.signup(email, password, name) : await api.claimAdmin(email, password, name || "Match Admin");
      onAuthenticated(res.token, res.user);
      setPassword("");
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };
  return <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="auth-heading"
  >
      <div className="w-full max-w-md bg-[#0c1329] border border-white/[0.1] rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 id="auth-heading" className="font-display text-2xl font-bold text-white">
            {tab === "login" ? "Sign in" : tab === "signup" ? "Create fan account" : "Admin setup"}
          </h2>
          <button
    type="button"
    onClick={onClose}
    aria-label="Close sign in dialog"
    className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-white/[0.06] text-slate-300"
  >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex gap-1 p-1 bg-[#0a1022] rounded-xl border border-white/[0.06]">
            {["login", "signup"].map((t) => <button
    key={t}
    type="button"
    onClick={() => {
      setTab(t);
      setError(null);
    }}
    className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${tab === t ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-white"}`}
  >
                {t === "login" ? "Sign in" : "Sign up"}
              </button>)}
            {adminClaimOpen && <button
    type="button"
    onClick={() => {
      setTab("admin");
      setError(null);
    }}
    className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${tab === "admin" ? "bg-amber-500 text-slate-950" : "text-slate-400 hover:text-white"}`}
  >
                Admin setup
              </button>}
          </div>

          <form onSubmit={(e) => void submit(e)} className="space-y-3.5">
            {tab !== "login" && <div>
                <label htmlFor="auth-name" className="block text-xs text-slate-300 mb-1">
                  Display name
                </label>
                <input
    id="auth-name"
    required
    value={name}
    onChange={(e) => setName(e.target.value)}
    placeholder="Garima Saxena"
    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#070b19] border border-white/[0.12] text-sm text-white placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-emerald-400"
  />
              </div>}
            <div>
              <label htmlFor="auth-email" className="block text-xs text-slate-300 mb-1">
                Email address
              </label>
              <input
    id="auth-email"
    type="email"
    required
    value={email}
    onChange={(e) => setEmail(e.target.value)}
    placeholder="fan@example.com"
    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#070b19] border border-white/[0.12] text-sm text-white placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-emerald-400"
  />
            </div>
            <div>
              <label htmlFor="auth-pass" className="block text-xs text-slate-300 mb-1">
                Password
              </label>
              <input
    id="auth-pass"
    type="password"
    required
    minLength={tab === "admin" ? 8 : 6}
    value={password}
    onChange={(e) => setPassword(e.target.value)}
    placeholder={tab === "admin" ? "Minimum 8 characters" : "Minimum 6 characters"}
    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#070b19] border border-white/[0.12] text-sm text-white placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-emerald-400"
  />
            </div>
            {error && <p role="alert" className="text-xs text-red-300 bg-red-500/15 border border-red-400/25 rounded-lg px-3 py-2">
                {error}
              </p>}
            <button
    type="submit"
    disabled={busy}
    className="w-full min-h-[46px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition-colors disabled:opacity-50"
  >
              {busy ? "Please wait\u2026" : tab === "login" ? "Sign in" : tab === "signup" ? "Create account" : "Claim admin role"}
            </button>
          </form>
        </div>
      </div>
    </div>;
};
const MATCH_ID = "demo";
function App() {
  const isOnline = useOnlineStatus();
  const [view, setView] = useState("home");
  const [match, setMatch] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [predictions, setPredictions] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [askHistory, setAskHistory] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [wsState, setWsState] = useState("connecting");
  const [replayNotice, setReplayNotice] = useState(null);
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [chatError, setChatError] = useState(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [predFeedback, setPredFeedback] = useState(null);
  const [predBusy, setPredBusy] = useState(false);
  const [askInput, setAskInput] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [askError, setAskError] = useState(null);
  const [listening, setListening] = useState(false);
  const [adminStatus, setAdminStatus] = useState(null);
  const lastSeqRef = useRef(0);
  const hasConnectedRef = useRef(false);
  const wsRef = useRef(null);
  const chatEndRef = useRef(null);
  const pushNotification = useCallback((item) => {
    setNotifications((prev) => [
      { ...item, id: `${Date.now()}-${Math.random()}`, timestamp: (/* @__PURE__ */ new Date()).toISOString(), read: false },
      ...prev.slice(0, 29)
    ]);
  }, []);
  const refreshScorecard = useCallback(async (id) => {
    try {
      const res = await api.getScorecard(id);
      setScorecard(res.scorecard);
      setSummaries(res.inningsSummaries);
    } catch {
    }
  }, []);
  const hydrateMatch = useCallback(async (id) => {
    setLoading(true);
    setError(null);
    try {
      const [detail, bRes, cRes] = await Promise.all([
        api.getMatchDetail(id),
        api.getBallsSince(id, 0),
        api.getChat(id)
      ]);
      setMatch(detail.match);
      setScorecard(detail.scorecard);
      setSummaries(detail.inningsSummaries);
      setLeaderboard(detail.leaderboard);
      setBalls(bRes.balls);
      setChatMessages(cRes.messages);
      lastSeqRef.current = Math.max(detail.match.lastSeq, ...bRes.balls.map((b) => b.seq), 0);
      cacheSnapshot(id, { match: detail.match, scorecard: detail.scorecard, balls: bRes.balls });
    } catch {
      const cached = loadSnapshot(id);
      if (cached) {
        setMatch(cached.match);
        setScorecard(cached.scorecard);
        setBalls(cached.balls);
      } else {
        setError("Unable to reach Krikbuzz Live server. Check connection and retry.");
      }
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    hasConnectedRef.current = false;
    lastSeqRef.current = 0;
    setReplayNotice(null);
    setAskHistory([]);
    void hydrateMatch(MATCH_ID);
  }, [hydrateMatch]);
  useEffect(() => {
    if (!token) {
      setPredictions([]);
      return;
    }
    api.getPredictions(MATCH_ID, token).then((res) => setPredictions(res.predictions)).catch(() => {
    });
  }, [token]);
  useEffect(() => {
    if (match && isOnline) {
      cacheSnapshot(match.id, { match, scorecard, balls });
    }
  }, [match?.lastSeq, scorecard, isOnline]);
  useEffect(() => {
    if (view === "chat") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [chatMessages.length, view]);
  useEffect(() => {
    if (!isOnline) {
      setWsState("offline");
      wsRef.current?.close();
      return;
    }
    let cancelled = false;
    let timer = 0;
    let attempt = 0;
    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const rawWsEnv = (import.meta.env?.VITE_WS_URL || "").replace(/\/+$/, "");
      const wsBase = rawWsEnv ? rawWsEnv.endsWith("/ws") ? rawWsEnv : `${rawWsEnv}/ws` : `${proto}//${window.location.host}/ws`;
      const q = hasConnectedRef.current ? `?matchId=${encodeURIComponent(MATCH_ID)}&since=${lastSeqRef.current}` : `?matchId=${encodeURIComponent(MATCH_ID)}`;
      const ws = new WebSocket(`${wsBase}${q}`);
      wsRef.current = ws;
      setWsState(hasConnectedRef.current ? "reconnecting" : "connecting");
      let replayed = 0;
      ws.onopen = () => {
        attempt = 0;
        hasConnectedRef.current = true;
        setWsState("live");
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "init" && msg.match) {
            setMatch((prev) => !prev || msg.match.lastSeq >= prev.lastSeq ? msg.match : prev);
            if (!msg.since && typeof msg.match.lastSeq === "number") {
              lastSeqRef.current = Math.max(lastSeqRef.current, msg.match.lastSeq);
            }
            return;
          }
          if (msg.type === "presence") {
            setMatch(
              (prev) => prev && prev.id === msg.matchId ? { ...prev, activeViewers: msg.activeViewers } : prev
            );
            return;
          }
          if (msg.type === "ball" && msg.ball) {
            const incoming = { ...msg.ball, replayed: Boolean(msg.replayed) };
            lastSeqRef.current = Math.max(lastSeqRef.current, incoming.seq);
            if (incoming.replayed) {
              replayed += 1;
              setReplayNotice(`Replayed ${replayed} missed delivery${replayed === 1 ? "" : "s"} in order.`);
            } else if (incoming.isWicket) {
              pushNotification({
                kind: "wicket",
                title: `WICKET \u2014 ${incoming.dismissedPlayer || incoming.batsman}`,
                body: `${incoming.bowler} (${incoming.wicketType || "out"}) at ${incoming.displayOver} ov`
              });
            }
            setBalls((prev) => {
              if (prev.some((b) => b.seq === incoming.seq)) return prev;
              return [...prev, incoming].sort((a, b) => a.seq - b.seq).slice(-240);
            });
            if (msg.score) {
              setMatch((prev) => {
                if (!prev || prev.id !== msg.matchId) return prev;
                if (incoming.seq < prev.lastSeq) return prev;
                const completed = Math.floor(msg.score.legalBalls / 6);
                return {
                  ...prev,
                  lastSeq: Math.max(prev.lastSeq, incoming.seq),
                  currentInnings: msg.score.innings,
                  score: msg.score,
                  currentOver: Math.min(prev.totalOvers, completed + 1),
                  nextPredictableOver: Math.min(prev.totalOvers, completed + 2),
                  latestBall: incoming
                };
              });
            }
            void refreshScorecard(msg.matchId);
            return;
          }
          if (msg.type === "commentary_update" || msg.type === "ball_commentary") {
            setBalls(
              (prev) => prev.map(
                (b) => b.seq === msg.seq ? { ...b, commentary: msg.commentary, commentarySource: msg.commentarySource } : b
              )
            );
            setMatch((prev) => {
              if (!prev || !prev.latestBall || prev.latestBall.seq !== msg.seq) return prev;
              return {
                ...prev,
                latestBall: {
                  ...prev.latestBall,
                  commentary: msg.commentary,
                  commentarySource: msg.commentarySource
                }
              };
            });
            return;
          }
          if (msg.type === "chat" && msg.message) {
            setChatMessages(
              (prev) => prev.some((m) => m.id === msg.message.id) ? prev : [...prev, msg.message]
            );
            return;
          }
          if (msg.type === "leaderboard_update" || msg.type === "leaderboard") {
            if (Array.isArray(msg.leaderboard)) setLeaderboard(msg.leaderboard);
            return;
          }
          if (msg.type === "prediction_scored" && Array.isArray(msg.scored)) {
            setPredictions(
              (prev) => prev.map((p) => msg.scored.find((s) => s.id === p.id) || p)
            );
            pushNotification({
              kind: "prediction",
              title: `Over ${msg.over} predictions scored`,
              body: `Actual runs: ${msg.actualRuns}. Leaderboard updated live.`
            });
            return;
          }
          if (msg.type === "innings_summary" && msg.summary) {
            setSummaries((prev) => [...prev.filter((s) => s.id !== msg.summary.id), msg.summary]);
            pushNotification({
              kind: "innings",
              title: `Innings ${msg.summary.innings} complete`,
              body: msg.summary.headline
            });
            return;
          }
          if (msg.type === "match_update" && msg.match) {
            setMatch(msg.match);
            void refreshScorecard(msg.matchId);
            return;
          }
          if (msg.type === "cycle_reset" && msg.match) {
            setMatch(msg.match);
            setBalls([]);
            setSummaries([]);
            void refreshScorecard(msg.matchId);
          }
        } catch {
        }
      };
      ws.onclose = () => {
        if (cancelled) return;
        setWsState("reconnecting");
        const delay = Math.min(7e3, 900 * Math.pow(1.6, attempt++));
        timer = window.setTimeout(connect, delay);
      };
    };
    connect();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      wsRef.current?.close();
    };
  }, [isOnline, pushNotification, refreshScorecard]);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const activeInnings = scorecard && scorecard.currentInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard?.innings1;
  const creaseBatters = activeInnings?.batters.filter((b) => b.isAtCrease) || [];
  const activeBowler = activeInnings?.bowlers.find((b) => b.isBowling) || null;
  const activeInningsBalls = match ? balls.filter((b) => b.innings === match.currentInnings) : balls;
  const latestBall = activeInningsBalls[activeInningsBalls.length - 1] || match?.latestBall || null;
  const handlePredict = async (bucket) => {
    setPredFeedback(null);
    if (!user || !token) {
      setAuthOpen(true);
      return;
    }
    if (!match) return;
    setPredBusy(true);
    try {
      const res = await api.submitPrediction(
        match.id,
        { innings: match.currentInnings, over: match.nextPredictableOver, bucket },
        token
      );
      setPredictions((prev) => [res.prediction, ...prev]);
      setPredFeedback({
        ok: true,
        text: `Locked ${bucket} runs for Over ${match.nextPredictableOver}.`
      });
    } catch (err) {
      setPredFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : "Prediction failed."
      });
    } finally {
      setPredBusy(false);
    }
  };
  const handleSendChat = async (e) => {
    e.preventDefault();
    setChatError(null);
    if (!user || !token) {
      setAuthOpen(true);
      return;
    }
    if (!chatInput.trim()) return;
    setChatBusy(true);
    try {
      const res = await api.sendChat(MATCH_ID, chatInput.trim(), token);
      setChatMessages(
        (prev) => prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      setChatInput("");
    } catch (err) {
      if (err instanceof ApiError) {
        setChatError(
          err.status === 422 ? `Blocked (422): ${err.message}` : err.status === 429 ? `Rate limit (429): ${err.message}` : err.message
        );
      } else {
        setChatError("Failed to send message.");
      }
    } finally {
      setChatBusy(false);
    }
  };
  const askQuestion = async (raw) => {
    const q = raw.trim();
    if (!q || askBusy) return;
    setAskError(null);
    setAskBusy(true);
    try {
      const res = await api.askMatch(MATCH_ID, q);
      setAskHistory((prev) => [
        {
          id: `${Date.now()}`,
          question: q,
          answer: res.answer,
          refused: res.refused,
          sources: res.sources,
          mode: res.mode,
          groundedAtSeq: res.groundedAtSeq,
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        },
        ...prev
      ]);
      setAskInput("");
    } catch (err) {
      setAskError(err instanceof ApiError ? err.message : "Could not answer right now.");
    } finally {
      setAskBusy(false);
    }
  };
  const toggleVoiceAsk = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setAskError("Voice recognition is not supported in this browser.");
      return;
    }
    const rec = new SR();
    rec.lang = "en-IN";
    rec.onresult = (e) => {
      const t = e.results?.[0]?.[0]?.transcript || "";
      if (t) void askQuestion(t);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  };
  const runAdminAction = async (payload, label) => {
    if (!token || !match) return;
    setAdminStatus(null);
    try {
      await api.simulate(match.id, payload, token);
      setAdminStatus(`Executed: ${label}`);
    } catch (err) {
      setAdminStatus(err instanceof ApiError ? err.message : "Failed.");
    }
  };
  const renderNav = (mobile) => NAV_ITEMS.map((item) => {
    const Icon = item.icon;
    const active = view === item.id;
    if (mobile) {
      return <button
        key={item.id}
        type="button"
        onClick={() => setView(item.id)}
        className={`flex flex-col items-center justify-center min-h-[44px] transition-colors ${active ? "text-emerald-400" : "text-slate-400"}`}
      >
            <Icon className="w-4 h-4" />
            <span className="text-[10px] font-medium mt-0.5 leading-none">{item.short}</span>
          </button>;
    }
    return <button
      key={item.id}
      type="button"
      onClick={() => setView(item.id)}
      className={`w-full flex items-center gap-3 px-3.5 py-2.5 min-h-[42px] rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${active ? "bg-emerald-500/15 text-emerald-300 border border-emerald-400/25" : "text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent"}`}
    >
          <Icon className="w-4 h-4 shrink-0" />
          <span>{item.label}</span>
        </button>;
  });
  const sortedBallsDesc = useMemo(() => [...balls].sort((a, b) => b.seq - a.seq), [balls]);
  const activePageTitle = NAV_ITEMS.find((n) => n.id === view)?.label || "Overview";
  const existingOverPick = match ? predictions.find(
    (p) => p.status === "pending" && p.innings === match.currentInnings && p.over === match.nextPredictableOver
  ) : void 0;
  return <div className="min-h-screen bg-[#070b19] text-slate-100 flex">
      {
    /* Desktop Sidebar */
  }
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 lg:left-0 bg-[#0a1022] border-r border-white/[0.07] p-4 gap-6 z-30">
        <div className="px-2 pt-1">
          <div className="font-display text-2xl font-bold tracking-tight text-white">
            Krikbuzz Live
          </div>
          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
            Live Match Broadcast
          </div>
        </div>

        <nav aria-label="Sidebar navigation" className="space-y-1">
          {renderNav(false)}
        </nav>

        {match && <div className="mt-auto space-y-2 pt-4 border-t border-white/[0.07]">
            <div className="px-2 text-[11px] font-medium text-slate-500">Live match</div>
            <div className="w-full text-left px-3 py-2 rounded-xl text-xs bg-[#0c1329] text-white border border-white/[0.12] flex items-center justify-between gap-2">
              <span className="font-semibold truncate">{match.title}</span>
              <span className="font-mono tabular-nums text-emerald-400 shrink-0">
                {match.score.runs}/{clampWickets(match.score.wickets)}
              </span>
            </div>
          </div>}
      </aside>

      {
    /* Main Column */
  }
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {
    /* Sticky Top Header */
  }
        <header className="sticky top-0 z-20 h-14 bg-[#0a1022]/90 backdrop-blur-md border-b border-white/[0.07] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden font-display text-xl font-bold text-white whitespace-nowrap">
              Krikbuzz
            </span>
            <span className="hidden lg:inline text-sm font-semibold text-white truncate">
              {activePageTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
    type="button"
    onClick={() => {
      setNotifOpen(true);
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    }}
    aria-label={`Open notifications (${unreadCount} unread)`}
    className="relative min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-white/[0.1] bg-[#0c1329] text-slate-200 hover:bg-slate-800 transition-colors"
  >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                  {unreadCount}
                </span>}
            </button>

            {user?.role === "admin" && <button
    type="button"
    onClick={() => setAdminOpen(true)}
    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg border border-amber-400/30 bg-amber-500/15 text-amber-300 text-xs font-semibold hover:bg-amber-500/25 transition-colors whitespace-nowrap"
  >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Admin
              </button>}

            {user ? <button
    type="button"
    onClick={() => {
      setToken(null);
      setUser(null);
      setAdminOpen(false);
    }}
    title="Sign out"
    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg border border-white/[0.1] bg-[#0c1329] text-xs font-semibold text-slate-200 hover:bg-slate-800 whitespace-nowrap"
  >
                <span className="max-w-[90px] truncate">{user.name}</span>
                <LogOut className="w-3.5 h-3.5 text-slate-400" />
              </button> : <button
    type="button"
    onClick={() => setAuthOpen(true)}
    className="px-4 py-1.5 min-h-[38px] rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
  >
                Sign in
              </button>}
          </div>
        </header>

        {
    /* Scrollable Content */
  }
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:pb-10 space-y-5">
          {!isOnline && <div role="status" className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-amber-500/15 border border-amber-400/30 text-xs text-amber-200">
              <WifiOff className="w-4 h-4 shrink-0" />
              Offline mode — showing cached localStorage scorecard. Missed balls will replay automatically on reconnect.
            </div>}

          {replayNotice && <div role="status" className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-xs text-emerald-200">
              <span>{replayNotice}</span>
              <button type="button" onClick={() => setReplayNotice(null)} className="underline">
                Dismiss
              </button>
            </div>}

          {error && !match && <div className="bg-[#0c1329] border border-red-400/30 rounded-2xl p-6 text-center space-y-3">
              <p className="text-sm text-red-300">{error}</p>
              <button
    type="button"
    onClick={() => void hydrateMatch(MATCH_ID)}
    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 text-sm font-semibold"
  >
                <RotateCcw className="w-4 h-4" /> Retry
              </button>
            </div>}

          {loading && !match ? <div className="h-52 rounded-2xl bg-[#0c1329] animate-pulse" /> : match ? <>
              {
    /* VIEW: OVERVIEW (no duplicate shortcut grids!) */
  }
              {view === "home" && <div className="space-y-5">
                  <ScoreStrip match={match} recentBalls={balls} wsState={wsState} />

                  <CricketGround
    latestBall={latestBall}
    score={match.score}
    battingColor={match.score.battingTeamCode === "IND" ? "#2563EB" : "#EAB308"}
    bowlingColor={match.score.bowlingTeamCode === "IND" ? "#2563EB" : "#EAB308"}
    battingTeam={match.score.battingTeam}
    bowlingTeam={match.score.bowlingTeam}
  />

                  {
    /* Crease & Bowler Summary */
  }
                  <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-[#0c1329] border border-white/[0.08] rounded-2xl p-5 space-y-3">
                      <h3 className="text-sm font-semibold text-white">At the Crease</h3>
                      {creaseBatters.length === 0 ? <p className="text-xs text-slate-400">Openers stepping onto the field.</p> : <div className="divide-y divide-white/[0.06]">
                          {creaseBatters.map((b) => <div key={b.playerId} className="py-2 flex items-center justify-between text-sm">
                              <span className="text-slate-100 font-medium">
                                {b.name}{b.isOnStrike ? " *" : ""}
                              </span>
                              <span className="font-mono tabular-nums text-xs text-slate-300">
                                <strong className="text-white text-sm">{b.runs}</strong> ({b.balls}) · SR {b.strikeRate.toFixed(1)}
                              </span>
                            </div>)}
                        </div>}
                    </div>

                    <div className="bg-[#0c1329] border border-white/[0.08] rounded-2xl p-5 space-y-3">
                      <h3 className="text-sm font-semibold text-white">Current Bowler &amp; Partnership</h3>
                      {activeBowler ? <div className="flex items-center justify-between text-sm py-2 border-b border-white/[0.06]">
                          <span className="text-slate-100 font-medium">{activeBowler.name}</span>
                          <span className="font-mono tabular-nums text-xs text-slate-300">
                            {activeBowler.wickets}-{activeBowler.runs} ({activeBowler.overs}) · Econ {activeBowler.economy.toFixed(2)}
                          </span>
                        </div> : null}
                      {scorecard && <div className="text-xs text-slate-400 font-mono tabular-nums">
                          Partnership: <strong className="text-white">{scorecard.currentPartnership.runs}</strong> runs ({scorecard.currentPartnership.balls} balls)
                        </div>}
                    </div>
                  </section>

                  {summaries.length > 0 && <section className="bg-[#0c1329] border border-emerald-400/25 rounded-2xl p-5 space-y-2">
                      <div className="text-xs font-mono text-emerald-300">
                        Innings {summaries[summaries.length - 1].innings} Recap · {summaries[summaries.length - 1].scoreLine}
                      </div>
                      <h3 className="font-display text-2xl font-bold text-white">
                        {summaries[summaries.length - 1].headline}
                      </h3>
                      <ul className="list-disc pl-5 text-sm text-slate-300 space-y-1">
                        {summaries[summaries.length - 1].highlights.map((h, i) => <li key={i}>{h}</li>)}
                      </ul>
                    </section>}
                </div>}

              {
    /* VIEW: BALL-BY-BALL */
  }
              {view === "feed" && <div className="space-y-5">
                  <ScoreStrip match={match} recentBalls={balls} wsState={wsState} />
                  <section className="bg-[#0c1329] border border-white/[0.08] rounded-2xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-white/[0.07] bg-[#0a1022] flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-white">Live Ball-by-Ball Commentary</h2>
                      <span className="font-mono text-xs text-slate-400 tabular-nums">{balls.length} deliveries</span>
                    </div>
                    {sortedBallsDesc.length === 0 ? <div className="p-8 text-center text-sm text-slate-400">No deliveries recorded yet.</div> : <ul className="divide-y divide-white/[0.06] max-h-[68vh] overflow-y-auto dark-scroll">
                        {sortedBallsDesc.map((ball, idx) => <li
    key={ball.seq}
    className={`px-5 py-3.5 flex items-start gap-3.5 ${idx === 0 ? "animate-ball-arrive" : ""} ${ball.isWicket ? "bg-red-500/10" : ""}`}
  >
                            <div className="flex flex-col items-center gap-1 w-11 shrink-0">
                              <span className="font-mono text-xs text-slate-300 tabular-nums">{ball.displayOver}</span>
                              <BallBadge outcome={ball.outcome} size="md" />
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                                <span>
                                  <strong className="text-slate-200">{ball.bowler}</strong> to{" "}
                                  <strong className="text-slate-200">{ball.batsman}</strong>
                                </span>
                                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  #{ball.seq}{ball.commentarySource === "ai" ? " \xB7 AI" : ""}
                                </span>
                              </div>
                              <p className="text-sm text-slate-200 leading-relaxed">{ball.commentary}</p>
                            </div>
                          </li>)}
                      </ul>}
                  </section>
                </div>}

              {
    /* VIEW: PREDICTIONS */
  }
              {view === "predict" && <div className="space-y-5">
                  <ScoreStrip match={match} recentBalls={balls} wsState={wsState} />
                  <section className="bg-[#0c1329] border border-white/[0.08] rounded-2xl p-6 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display text-3xl font-bold text-white">
                          Predict Innings {match.currentInnings}, Over {match.nextPredictableOver}
                        </h2>
                        <p className="text-xs text-slate-400 mt-1">
                          +10 pts exact bucket · +3 pts adjacent bucket · Locks when the over starts
                        </p>
                      </div>
                      <span className="font-mono text-xs text-slate-300 tabular-nums">
                        Live: Over {match.currentOver}
                      </span>
                    </div>

                    {!match.predictionOpen ? <div className="flex items-center gap-2 text-sm text-slate-300 bg-[#0a1022] border border-white/[0.07] rounded-xl p-4">
                        <Lock className="w-4 h-4 shrink-0" />
                        Predictions reopen once the next innings starts.
                      </div> : existingOverPick ? <div className="flex items-center justify-between gap-3 bg-emerald-500/15 border border-emerald-400/30 rounded-xl p-4">
                        <div className="text-sm text-emerald-200">
                          Locked pick for Over {match.nextPredictableOver}:{" "}
                          <strong className="font-mono">{existingOverPick.bucket}</strong> runs
                        </div>
                        <Lock className="w-4 h-4 text-emerald-300" />
                      </div> : <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {BUCKETS.map((b) => <button
    key={b.value}
    type="button"
    disabled={predBusy}
    onClick={() => void handlePredict(b.value)}
    className="min-h-[72px] px-4 py-3 rounded-xl bg-[#0a1022] border border-white/[0.1] hover:border-emerald-400 hover:bg-emerald-500/15 text-left transition-colors disabled:opacity-50"
  >
                            <div className="font-display text-2xl font-bold text-white tabular-nums">{b.title}</div>
                            <div className="text-xs text-slate-400 mt-0.5">{b.subtitle}</div>
                          </button>)}
                      </div>}

                    {predFeedback && <p role="status" className={`text-xs rounded-lg px-3.5 py-2.5 ${predFeedback.ok ? "bg-emerald-500/15 text-emerald-200" : "bg-red-500/15 text-red-200"}`}>
                        {predFeedback.text}
                      </p>}
                  </section>

                  {predictions.length > 0 && <section className="bg-[#0c1329] border border-white/[0.08] rounded-2xl overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-white/[0.07] bg-[#0a1022] text-sm font-semibold text-white">
                        Your Prediction History
                      </div>
                      <ul className="divide-y divide-white/[0.06]">
                        {predictions.map((p) => <li key={p.id} className="px-5 py-3 flex items-center justify-between text-sm">
                            <span className="text-slate-200">
                              Inn {p.innings}, Over {p.over} · <span className="font-mono text-slate-400">{p.bucket}</span>
                            </span>
                            <span className={`font-mono text-xs tabular-nums ${p.status === "pending" ? "text-amber-300" : p.points > 0 ? "text-emerald-300 font-semibold" : "text-slate-400"}`}>
                              {p.status === "pending" ? "Pending" : `Actual ${p.actualRuns} (+${p.points} pts)`}
                            </span>
                          </li>)}
                      </ul>
                    </section>}
                </div>}

              {
    /* VIEW: LEADERBOARD */
  }
              {view === "leaderboard" && <section className="bg-[#0c1329] border border-white/[0.08] rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-white/[0.07] bg-[#0a1022] flex items-center justify-between">
                    <h2 className="text-base font-semibold text-white flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-amber-400" /> Live Prediction Leaderboard
                    </h2>
                    <span className="font-mono text-xs text-slate-400">{leaderboard.length} fans</span>
                  </div>
                  {leaderboard.length === 0 ? <div className="p-8 text-center text-sm text-slate-400">
                      No scores yet. Make a prediction before the next over starts.
                    </div> : <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="text-left text-xs text-slate-400 border-b border-white/[0.07]">
                            <th className="py-3 pl-5 pr-2 font-medium w-12">Rank</th>
                            <th className="py-3 px-2 font-medium">Fan</th>
                            <th className="py-3 px-2 text-right font-medium">Exact (+10)</th>
                            <th className="py-3 px-2 text-right font-medium">Adj (+3)</th>
                            <th className="py-3 pl-2 pr-5 text-right font-medium">Points</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.06]">
                          {leaderboard.map((row, idx) => <tr key={row.userId} className={user?.id === row.userId ? "bg-emerald-500/10" : ""}>
                              <td className="py-3 pl-5 pr-2 font-mono text-slate-400 tabular-nums">#{idx + 1}</td>
                              <td className="py-3 px-2 font-medium text-white">
                                {row.name}{user?.id === row.userId ? " (You)" : ""}
                              </td>
                              <td className="py-3 px-2 text-right font-mono text-slate-300 tabular-nums">{row.exactHits}</td>
                              <td className="py-3 px-2 text-right font-mono text-slate-300 tabular-nums">{row.adjacentHits}</td>
                              <td className="py-3 pl-2 pr-5 text-right font-mono font-bold text-emerald-400 tabular-nums">{row.points}</td>
                            </tr>)}
                        </tbody>
                      </table>
                    </div>}
                </section>}

              {
    /* VIEW: FAN CHAT */
  }
              {view === "chat" && <section className="bg-[#0c1329] border border-white/[0.08] rounded-2xl flex flex-col overflow-hidden h-[72vh] min-h-[460px]">
                  <div className="px-5 py-3.5 border-b border-white/[0.07] bg-[#0a1022] flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Live Fan Chat</h2>
                    <span className="font-mono text-xs text-slate-400">Rate limit 5/10s · AI moderated</span>
                  </div>
                  <div className="flex-1 overflow-y-auto dark-scroll p-5 space-y-3.5">
                    {chatMessages.length === 0 ? <div className="h-full flex items-center justify-center text-sm text-slate-500">
                        No messages yet. Cheer on your team respectfully.
                      </div> : chatMessages.map((m) => <div key={m.id} className="space-y-0.5">
                          <div className="flex items-baseline gap-2 text-xs">
                            <span className="font-semibold text-white">{m.userName}</span>
                            {m.userRole === "admin" && <span className="font-mono text-[11px] text-amber-400">admin</span>}
                            <span className="font-mono text-[11px] text-slate-500 ml-auto tabular-nums">
                              {new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </div>
                          <p className="text-sm text-slate-200 break-words">{m.text}</p>
                        </div>)}
                    <div ref={chatEndRef} />
                  </div>
                  <div className="p-4 border-t border-white/[0.07] bg-[#0a1022] space-y-2">
                    {chatError && <p role="alert" className="text-xs text-red-300 bg-red-500/15 border border-red-400/25 rounded-lg px-3 py-2">
                        {chatError}
                      </p>}
                    <form onSubmit={(e) => void handleSendChat(e)} className="flex items-center gap-2">
                      <input
    value={chatInput}
    onChange={(e) => setChatInput(e.target.value)}
    maxLength={280}
    placeholder={user ? "Write a message\u2026" : "Sign in to chat\u2026"}
    className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl bg-[#070b19] border border-white/[0.12] text-sm text-white placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-emerald-400"
  />
                      <button
    type="submit"
    disabled={chatBusy}
    aria-label="Send message"
    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-50"
  >
                        <Send className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                </section>}

              {
    /* VIEW: ASK AI */
  }
              {view === "ask" && <section className="bg-[#0c1329] border border-white/[0.08] rounded-2xl flex flex-col overflow-hidden min-h-[520px]">
                  <div className="px-5 py-3.5 border-b border-white/[0.07] bg-[#0a1022] flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Ask the Match (Grounded AI)</h2>
                    <span className="font-mono text-xs text-slate-400">Refuses outside facts</span>
                  </div>
                  <div className="flex-1 p-5 space-y-4 overflow-y-auto dark-scroll">
                    <div className="flex flex-wrap gap-2">
                      {SUGGESTED_QUESTIONS.map((q) => <button
    key={q}
    type="button"
    onClick={() => void askQuestion(q)}
    className="px-3 py-2 rounded-lg bg-[#0a1022] border border-white/[0.09] hover:border-sky-400/50 text-xs text-slate-200 transition-colors"
  >
                          {q}
                        </button>)}
                    </div>

                    {askHistory.length === 0 ? <p className="text-sm text-slate-400 py-6">
                        Ask anything about runs, wickets, overs, top scorer, or say <strong className="text-slate-200">Hi</strong> for help. Outside facts like weather or career history are politely refused.
                      </p> : <div className="space-y-3">
                        {askHistory.map((item) => <div key={item.id} className="bg-[#0a1022] border border-white/[0.07] rounded-xl p-4 space-y-2">
                            <p className="text-xs font-semibold text-sky-300">{item.question}</p>
                            <p className={`text-sm leading-relaxed ${item.refused ? "text-amber-300" : "text-slate-100"}`}>
                              {item.answer}
                            </p>
                            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                              <span>
                                {item.refused ? "Refused (out of match scope)" : `Grounded \xB7 Seq #${item.groundedAtSeq}`}
                                {item.sources.length ? ` \xB7 ${item.sources.join(", ")}` : ""}
                              </span>
                              <button
    type="button"
    aria-label="Read aloud"
    onClick={() => {
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(item.answer));
      }
    }}
    className="p-1 hover:text-slate-200"
  >
                                <Volume2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>)}
                      </div>}
                  </div>
                  <div className="p-4 border-t border-white/[0.07] bg-[#0a1022] space-y-2">
                    {askError && <p role="alert" className="text-xs text-red-300">{askError}</p>}
                    <form
    onSubmit={(e) => {
      e.preventDefault();
      void askQuestion(askInput);
    }}
    className="flex items-center gap-2"
  >
                      <button
    type="button"
    onClick={toggleVoiceAsk}
    aria-label="Ask by voice"
    className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border ${listening ? "bg-red-600 border-red-500 text-white" : "bg-[#070b19] border-white/[0.12] text-slate-200 hover:bg-slate-800"}`}
  >
                        {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      </button>
                      <input
    value={askInput}
    onChange={(e) => setAskInput(e.target.value)}
    placeholder={listening ? "Listening\u2026" : "Ask about top scorer, wickets, overs\u2026"}
    className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl bg-[#070b19] border border-white/[0.12] text-sm text-white placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-sky-400"
  />
                      <button
    type="submit"
    disabled={askBusy || !askInput.trim()}
    aria-label="Submit question"
    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-50"
  >
                        <Send className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                </section>}
            </> : null}
        </main>
      </div>

      {
    /* Mobile Bottom Navigation */
  }
      <nav
    aria-label="Mobile navigation"
    className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0a1022]/95 backdrop-blur-md border-t border-white/[0.08] pb-safe"
  >
        <div className="grid grid-cols-6 h-14">{renderNav(true)}</div>
      </nav>

      {
    /* Real Notification Drawer */
  }
      {notifOpen && <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Match notifications">
          <div className="w-full max-w-sm bg-[#0a1022] border-l border-white/[0.08] h-full flex flex-col">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="font-semibold text-white">Live Notifications</h2>
              <div className="flex items-center gap-2">
                {notifications.length > 0 && <button type="button" onClick={() => setNotifications([])} className="text-xs text-slate-400 hover:text-white">
                    Clear
                  </button>}
                <button type="button" onClick={() => setNotifOpen(false)} aria-label="Close notifications" className="p-1.5 text-slate-300 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto dark-scroll p-4 space-y-2.5">
              {notifications.length === 0 ? <p className="text-xs text-slate-500 text-center py-8">
                  Wickets, scored predictions, and innings recaps appear here in real time.
                </p> : notifications.map((n) => <div key={n.id} className="p-3.5 rounded-xl bg-[#0c1329] border border-white/[0.07] space-y-1">
                    <div className="text-xs font-semibold text-white">{n.title}</div>
                    <p className="text-xs text-slate-400">{n.body}</p>
                  </div>)}
            </div>
          </div>
        </div>}

      {
    /* Admin Controls Drawer */
  }
      {adminOpen && user?.role === "admin" && token && match && <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Admin simulator controls">
          <div className="w-full max-w-sm bg-[#0a1022] border-l border-white/[0.08] h-full p-5 flex flex-col gap-5 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <h2 className="font-display text-2xl font-bold text-white">Admin Simulator</h2>
              <button type="button" onClick={() => setAdminOpen(false)} aria-label="Close admin panel" className="p-1.5 text-slate-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => void runAdminAction({ action: match.simulatorPaused ? "resume" : "pause" }, match.simulatorPaused ? "Resume" : "Pause")} className="min-h-[42px] rounded-xl bg-[#0c1329] border border-white/[0.1] text-xs font-semibold text-white">
                {match.simulatorPaused ? "Resume live" : "Pause live"}
              </button>
              <button type="button" onClick={() => void runAdminAction({ action: "complete_over" }, "Finish over")} className="min-h-[42px] rounded-xl bg-[#0c1329] border border-white/[0.1] text-xs font-semibold text-white">
                Finish over
              </button>
              <button type="button" onClick={() => void runAdminAction({ action: "end_innings" }, "End innings")} className="min-h-[42px] rounded-xl bg-[#0c1329] border border-white/[0.1] text-xs font-semibold text-white">
                End innings
              </button>
              <button type="button" onClick={() => void runAdminAction({ action: "reset" }, "Reset cycle")} className="min-h-[42px] rounded-xl bg-red-500/15 border border-red-400/30 text-xs font-semibold text-red-300">
                Reset cycle
              </button>
            </div>
            <div className="space-y-2">
              <div className="text-xs text-slate-400">Inject delivery</div>
              <div className="grid grid-cols-3 gap-2">
                {[
    ["0 DOT", { outcome: "0", runsOffBat: 0 }],
    ["1 RUN", { outcome: "1", runsOffBat: 1 }],
    ["2 RUNS", { outcome: "2", runsOffBat: 2 }],
    ["4 FOUR", { outcome: "4", runsOffBat: 4 }],
    ["6 SIX", { outcome: "6", runsOffBat: 6 }],
    ["WICKET", { outcome: "W", isWicket: true, wicketType: "Bowled" }],
    ["WIDE", { outcome: "WD", extraType: "wide" }],
    ["NO BALL", { outcome: "NB", extraType: "noball", runsOffBat: 0 }],
    ["LEG BYE", { outcome: "LB", extraType: "legbye", runsOffBat: 1 }]
  ].map(([label, payload]) => <button
    key={label}
    type="button"
    onClick={() => void runAdminAction(payload, label)}
    className="min-h-[44px] rounded-xl bg-[#0c1329] border border-white/[0.1] hover:border-emerald-400/50 text-xs font-mono font-semibold text-slate-100"
  >
                    {label}
                  </button>)}
              </div>
            </div>
            {adminStatus && <p role="status" className="text-xs font-mono text-emerald-300 bg-emerald-500/15 rounded-lg px-3 py-2">
                {adminStatus}
              </p>}
          </div>
        </div>}

      <AuthModal
    open={authOpen}
    onClose={() => setAuthOpen(false)}
    onAuthenticated={(tok, usr) => {
      setToken(tok);
      setUser(usr);
    }}
  />
    </div>;
}
export {
  App as default
};
