class ApiError extends Error {
  status;
  data;
  constructor(message, status, data = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}
const API_BASE = (import.meta.env?.VITE_API_URL || "").replace(/\/+$/, "");
async function request(url, options = {}, token) {
  const headers = {
    ...options.headers
  };
  if (options.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const fullUrl = /^https?:\/\//i.test(url) ? url : `${API_BASE}${url}`;
  const res = await fetch(fullUrl, { ...options, headers });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }
  if (!res.ok) {
    throw new ApiError(
      String(json.error || `Request failed (${res.status})`),
      res.status,
      json
    );
  }
  return json;
}
const api = {
  getAuthStatus: () => request("/api/auth/status"),
  signup: (email, password, name) => request("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify({ email, password, name })
  }),
  login: (email, password) => request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password })
  }),
  claimAdmin: (email, password, name) => request("/api/auth/claim-admin", {
    method: "POST",
    body: JSON.stringify({ email, password, name })
  }),
  getMatches: () => request("/api/matches"),
  getMatchDetail: (matchId) => request(`/api/matches/${encodeURIComponent(matchId)}`),
  getBallsSince: (matchId, since) => request(
    `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`
  ),
  getScorecard: (matchId) => request(
    `/api/matches/${encodeURIComponent(matchId)}/scorecard`
  ),
  getPredictions: (matchId, token) => request(
    `/api/matches/${encodeURIComponent(matchId)}/predictions`,
    {},
    token
  ),
  submitPrediction: (matchId, payload, token) => request(
    `/api/matches/${encodeURIComponent(matchId)}/predictions`,
    { method: "POST", body: JSON.stringify(payload) },
    token
  ),
  getLeaderboard: (matchId) => request(
    `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
  ),
  getChat: (matchId) => request(`/api/matches/${encodeURIComponent(matchId)}/chat`),
  sendChat: (matchId, text, token) => request(
    `/api/matches/${encodeURIComponent(matchId)}/chat`,
    { method: "POST", body: JSON.stringify({ text }) },
    token
  ),
  askMatch: (matchId, question) => request(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
    method: "POST",
    body: JSON.stringify({ question })
  }),
  simulate: (matchId, payload, token) => request(
    `/api/matches/${encodeURIComponent(matchId)}/simulate`,
    { method: "POST", body: JSON.stringify(payload) },
    token
  )
};
export {
  ApiError,
  api
};
