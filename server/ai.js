import { GoogleGenAI } from "@google/genai";
const hasKey = Boolean(process.env.GEMINI_API_KEY?.trim());
const ai = hasKey ? new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } }
}) : null;
const MODEL = "gemini-helium";
function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}
const SEVERE_ABUSE_PATTERNS = [
  /\b(fuck(ing|er|off|you)?|motherfuck(er|ing)?|bitch(es)?|asshole|cunt|bastard|dickhead|slut|whore|retard(ed)?)\b/i,
  /\b(kill\s+yourself|go\s+die|i\s+will\s+kill|hope\s+you\s+die|rape)\b/i,
  /\b(chutiya|madarchod|behenchod|bhenchod|bhosdike|gandu|harami|randi|kamina|kutte)\b/i,
  /\b(nigger|faggot|kike|spic|chink)\b/i
];
function checkDeterministicAbuse(text) {
  const normalized = text.replace(/[^a-zA-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  for (const pattern of SEVERE_ABUSE_PATTERNS) {
    if (pattern.test(normalized) || pattern.test(text)) {
      return {
        abusive: true,
        reason: "Message blocked for abusive or profane language."
      };
    }
  }
  return { abusive: false, reason: "" };
}
function buildFallbackCommentary(ball, score) {
  if (ball.isWicket) {
    return `Wicket! ${ball.dismissedPlayer || ball.batsman} is out (${ball.wicketType || "out"}) off ${ball.bowler}. ${score.battingTeamCode} are ${score.runs}/${score.wickets} after ${score.overs} overs.`;
  }
  if (ball.extraType === "wide") {
    return `Wide ball from ${ball.bowler}, ${ball.totalRuns} extra run added. ${score.battingTeamCode} move to ${score.runs}/${score.wickets} (${score.overs} ov).`;
  }
  if (ball.extraType === "noball") {
    return `No-ball by ${ball.bowler}, ${ball.totalRuns} run(s) added. ${score.battingTeamCode} reach ${score.runs}/${score.wickets} (${score.overs} ov).`;
  }
  if (ball.runsOffBat === 6) {
    return `Six! ${ball.batsman} launches ${ball.bowler} over the boundary. ${score.battingTeamCode} move to ${score.runs}/${score.wickets} (${score.overs}).`;
  }
  if (ball.runsOffBat === 4) {
    return `Four! ${ball.batsman} sends ${ball.bowler} to the fence. ${score.battingTeamCode} reach ${score.runs}/${score.wickets} (${score.overs}).`;
  }
  if (ball.totalRuns === 0) {
    return `Dot ball \u2014 ${ball.bowler} keeps it tight to ${ball.batsman}. ${score.battingTeamCode} stay at ${score.runs}/${score.wickets} (${score.overs}).`;
  }
  return `${ball.batsman} takes ${ball.totalRuns} off ${ball.bowler}. ${score.battingTeamCode} advance to ${score.runs}/${score.wickets} after ${score.overs} overs.`;
}
async function generateBallCommentary(ball, score) {
  if (!ai) {
    return { text: buildFallbackCommentary(ball, score), source: "fallback" };
  }
  try {
    const fact = {
      over: ball.displayOver,
      innings: ball.innings,
      batsman: ball.batsman,
      bowler: ball.bowler,
      outcome: ball.outcome,
      runsOffBat: ball.runsOffBat,
      extraType: ball.extraType,
      extraRuns: ball.extraRuns,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      dismissedPlayer: ball.dismissedPlayer,
      scoreLine: `${score.battingTeamCode} ${score.runs}/${score.wickets} (${score.overs} ov, CRR ${score.runRate})`,
      target: score.target,
      requiredRuns: score.requiredRuns,
      ballsRemaining: score.ballsRemaining
    };
    const interaction = await withTimeout(
      ai.interactions.create({
        model: MODEL,
        input: `Write exactly one punchy, natural live cricket commentary sentence (max 22 words) using ONLY these facts: ${JSON.stringify(fact)}`,
        system_instruction: "You are a concise cricket broadcast commentator. Use ONLY the provided JSON ball facts. If you mention the score or over, copy scoreLine/over verbatim. Never invent speeds, shot distances, crowd details, weather, historical records, or player backgrounds. Output one plain sentence only, no quotes, no emojis.",
        generation_config: { thinking_level: "minimal" },
        store: false
      }),
      3500,
      "commentary"
    );
    const out = interaction.output_text?.trim().replace(/^["']|["']$/g, "");
    if (!out) {
      return { text: buildFallbackCommentary(ball, score), source: "fallback" };
    }
    return { text: out.split("\n")[0].trim(), source: "ai" };
  } catch (err) {
    console.warn("[ai] Commentary fallback due to API error:", err.message);
    return { text: buildFallbackCommentary(ball, score), source: "fallback" };
  }
}
async function moderateChatMessage(text) {
  const preCheck = checkDeterministicAbuse(text);
  if (preCheck.abusive) {
    return { allowed: false, reason: preCheck.reason, moderatedBy: "filter" };
  }
  if (!ai) {
    return { allowed: true, reason: "", moderatedBy: "filter" };
  }
  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: MODEL,
        input: `Evaluate this live cricket fan chat message for moderation:
"${text.replace(/"/g, '\\"')}"`,
        system_instruction: "You are a strict live sports chat moderator. Flag messages containing abuse, insults, profanity, slurs, hate speech, threats, harassment, sexual content, or severe toxicity in English or Hindi/Hinglish. Allow normal passionate cricket banter, cheers, team rivalry, predictions, and emojis. Return JSON matching the schema.",
        generation_config: { thinking_level: "minimal" },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              allowed: { type: "boolean", description: "True if safe to post in fan chat, false if abusive." },
              reason: { type: "string", description: "Short polite reason if blocked, empty string if allowed." }
            },
            required: ["allowed", "reason"]
          }
        },
        store: false
      }),
      1800,
      "moderation"
    );
    const raw = interaction.output_text?.trim();
    if (!raw) return { allowed: true, reason: "", moderatedBy: "ai" };
    const parsed = JSON.parse(raw);
    return {
      allowed: Boolean(parsed.allowed),
      reason: parsed.allowed ? "" : parsed.reason?.trim() || "Message blocked by AI moderation for violating chat guidelines.",
      moderatedBy: "ai"
    };
  } catch (err) {
    console.warn("[ai] Moderation API fallback:", err.message);
    return { allowed: true, reason: "", moderatedBy: "filter" };
  }
}
async function answerMatchQuestion(question, facts) {
  const normalized = question.trim().toLowerCase().replace(/[!?.]+$/g, "");
  if (/^(hi|hello|hey|namaste|hola|good\s+(morning|afternoon|evening)|yo)$/.test(normalized)) {
    return {
      answer: "Hello! I am Krikbuzz Match Analyst. Ask me anything grounded in the live ball-by-ball feed\u2014such as the current score, top scorer, leading wicket-taker, extras, or highest-scoring over.",
      refused: false,
      sources: ["Assistant Guide"],
      mode: "deterministic"
    };
  }
  if (/^(help|what can you do|commands|how does this work|who are you)$/.test(normalized)) {
    return {
      answer: 'I answer questions strictly from this match\u2019s stored ball-by-ball data. Try: "Who is the top scorer?", "Who took the most wickets?", "What is the current score and run rate?", or "Which over was most expensive?". I will politely refuse outside facts like weather or career history.',
      refused: false,
      sources: ["Assistant Guide"],
      mode: "deterministic"
    };
  }
  if (!ai) {
    return deterministicAnswer(question, facts);
  }
  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: MODEL,
        input: `MATCH_FACTS:
${JSON.stringify(facts)}

QUESTION: ${question}`,
        system_instruction: [
          "You are Krikbuzz Live Match Analyst. Answer questions strictly and ONLY using MATCH_FACTS JSON.",
          "ABSOLUTE RULES:",
          "1. Never invent, extrapolate, estimate, or recall any number, player career stat, weather, pitch history, crowd figure, toss rumor, betting odd, or external cricket fact not explicitly inside MATCH_FACTS.",
          "2. If MATCH_FACTS does not contain the answer (for example: weather, stadium capacity, player age, past tournaments, future schedule, umpire names, or empty stats with 0 balls), set refused=true and explain clearly in one sentence what data is not available in the match feed.",
          "3. Every statistic you quote must match MATCH_FACTS exactly.",
          '4. List short labels in sources describing which sections of MATCH_FACTS you cited (e.g., "Scoreboard", "Top Scorer", "Bowling Figures", "Innings 1 Extras").',
          "5. Keep answers concise (1 to 3 clear sentences), natural, and helpful."
        ].join("\n"),
        generation_config: { thinking_level: "low" },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              answer: { type: "string" },
              refused: { type: "boolean" },
              sources: { type: "array", items: { type: "string" } }
            },
            required: ["answer", "refused", "sources"]
          }
        },
        store: false
      }),
      6500,
      "ask"
    );
    const raw = interaction.output_text?.trim();
    if (!raw) throw new Error("Empty response from Gemini API");
    const parsed = JSON.parse(raw);
    return {
      answer: parsed.answer?.trim() || "Unable to derive an answer from the current match data.",
      refused: Boolean(parsed.refused),
      sources: Array.isArray(parsed.sources) ? parsed.sources.slice(0, 5) : [],
      mode: "ai"
    };
  } catch (err) {
    console.warn("[ai] Ask fallback to deterministic facts engine:", err.message);
    return deterministicAnswer(question, facts);
  }
}
function deterministicAnswer(question, facts) {
  const q = question.toLowerCase();
  const topScorer = facts.topScorer;
  const topWicketTaker = facts.topWicketTaker;
  const innings1 = facts.innings1;
  const innings2 = facts.innings2;
  const highestOver = facts.highestOver;
  if (/(weather|rain|pitch|crowd|capacity|umpire|salary|age|wife|career|world cup|ipl 20|schedule|tomorrow|odds|bet|prediction winner)/.test(q)) {
    return {
      answer: "I can only answer using recorded ball-by-ball data from this match. That detail is not stored in the live feed.",
      refused: true,
      sources: ["Guardrail: Out of Match Scope"],
      mode: "deterministic"
    };
  }
  if (/top scorer|highest run|most runs|leading run/.test(q) && topScorer) {
    return {
      answer: `${topScorer.name} (${topScorer.team}) is the top scorer with ${topScorer.runs} runs off ${topScorer.balls} balls (SR ${topScorer.strikeRate}).`,
      refused: false,
      sources: ["Batting Card", "Top Scorer"],
      mode: "deterministic"
    };
  }
  if (/wicket|bowler|most wickets|best bowling/.test(q) && topWicketTaker) {
    return {
      answer: `${topWicketTaker.name} (${topWicketTaker.team}) leads the bowling with ${topWicketTaker.wickets} wicket(s) for ${topWicketTaker.runs} runs in ${topWicketTaker.overs} overs.`,
      refused: false,
      sources: ["Bowling Figures"],
      mode: "deterministic"
    };
  }
  if (/highest over|most expensive|biggest over/.test(q) && highestOver) {
    return {
      answer: `The highest-scoring over so far is Over ${highestOver.over} (Innings ${highestOver.innings}) bowled by ${highestOver.bowler}, going for ${highestOver.runs} runs.`,
      refused: false,
      sources: ["Over Summaries"],
      mode: "deterministic"
    };
  }
  if (/extra|wide|no.?ball/.test(q)) {
    const active = innings2 || innings1;
    return {
      answer: `${active.team} have received ${active.extras.total} extra(s) so far (${active.extras.wides} wides, ${active.extras.noBalls} no-balls).`,
      refused: false,
      sources: ["Extras Summary"],
      mode: "deterministic"
    };
  }
  if (/partnership/.test(q)) {
    const p = facts.currentPartnership;
    if (p) {
      return {
        answer: `The current partnership between ${p.batters.join(" and ")} is ${p.runs} run(s) off ${p.balls} legal ball(s).`,
        refused: false,
        sources: ["Partnership"],
        mode: "deterministic"
      };
    }
  }
  if (/four|six|boundar/.test(q)) {
    const active = innings2 || innings1;
    return {
      answer: `${active.team} have hit ${active.fours ?? 0} four(s) and ${active.sixes ?? 0} six(es) in the current innings.`,
      refused: false,
      sources: ["Boundary Count"],
      mode: "deterministic"
    };
  }
  if (/score|run rate|target|need|chase|overs?/.test(q)) {
    if (innings2) {
      return {
        answer: `${innings2.team} are ${innings2.runs}/${innings2.wickets} in ${innings2.overs} overs (CRR ${innings2.runRate}), needing ${innings2.requiredRuns} runs off ${innings2.ballsRemaining} balls to chase ${innings2.target}.`,
        refused: false,
        sources: ["Innings 2 Scoreboard"],
        mode: "deterministic"
      };
    }
    return {
      answer: `${innings1.team} are ${innings1.runs}/${innings1.wickets} in ${innings1.overs} overs at a run rate of ${innings1.runRate}.`,
      refused: false,
      sources: ["Innings 1 Scoreboard"],
      mode: "deterministic"
    };
  }
  return {
    answer: "I do not have enough recorded match data to answer that specific question. Try asking about the current score, top scorer, leading wicket-taker, extras, or highest over.",
    refused: true,
    sources: ["Guardrail: Unsupported Query"],
    mode: "deterministic"
  };
}
async function generateInningsSummary(matchId, innings, cycle, teamCode, teamName, facts, scoreLine) {
  const inningsKey = innings === 1 ? "innings1" : "innings2";
  const innData = facts[inningsKey];
  const batters = facts.batters || [];
  const bowlers = facts.bowlers || [];
  const topBat = batters.filter((b) => b.innings === innings).sort((a, b) => b.runs - a.runs)[0];
  const topBowl = bowlers.filter((b) => b.innings === innings).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const fallbackSummary = {
    id: `sum_${matchId}_c${cycle}_i${innings}`,
    matchId,
    innings,
    cycle,
    teamCode,
    teamName,
    scoreLine,
    headline: `${teamName} finish on ${scoreLine}`,
    highlights: [
      topBat ? `${topBat.name} led the batting with ${topBat.runs} runs off ${topBat.balls} balls.` : `Completed ${innData?.overs || "0.0"} overs at ${innData?.runRate || 0} RPO.`,
      topBowl ? `${topBowl.name} returned ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs.` : `Conceded ${innData?.extras.total || 0} extra runs.`,
      `Boundaries hit: ${innData?.fours || 0} fours and ${innData?.sixes || 0} sixes (${innData?.extras.total || 0} extras).`
    ],
    source: "computed",
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  if (!ai) return fallbackSummary;
  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: MODEL,
        input: `Create a grounded Innings ${innings} recap for ${teamName} (${scoreLine}) using ONLY this data: ${JSON.stringify({
          innings: innData,
          topBatters: batters.filter((b) => b.innings === innings).slice(0, 4),
          topBowlers: bowlers.filter((b) => b.innings === innings).slice(0, 4)
        })}`,
        system_instruction: "You are a concise cricket broadcast producer. Return JSON with a punchy headline and EXACTLY 3 factual highlights grounded strictly in the provided data. Never invent numbers.",
        generation_config: { thinking_level: "low" },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              headline: { type: "string" },
              highlights: {
                type: "array",
                items: { type: "string" },
                minItems: 3,
                maxItems: 3
              }
            },
            required: ["headline", "highlights"]
          }
        },
        store: false
      }),
      6e3,
      "innings_summary"
    );
    const raw = interaction.output_text?.trim();
    if (!raw) return fallbackSummary;
    const parsed = JSON.parse(raw);
    if (!parsed.headline || !Array.isArray(parsed.highlights) || parsed.highlights.length < 3) {
      return fallbackSummary;
    }
    return {
      ...fallbackSummary,
      headline: parsed.headline.trim(),
      highlights: parsed.highlights.slice(0, 3).map((h) => h.trim()),
      source: "ai"
    };
  } catch (err) {
    console.warn("[ai] Innings summary fallback:", err.message);
    return fallbackSummary;
  }
}
export {
  answerMatchQuestion,
  buildFallbackCommentary,
  generateBallCommentary,
  generateInningsSummary,
  moderateChatMessage
};
