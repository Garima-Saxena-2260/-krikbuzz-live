import crypto from "crypto";
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1e3;
const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString("hex");
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, storedHash) {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}
function toPublicUser(user, points = 0) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    points,
    createdAt: user.createdAt
  };
}
function base64UrlEncode(input) {
  return Buffer.from(input, "utf8").toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function base64UrlDecode(input) {
  const padLen = (4 - input.length % 4) % 4;
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  return Buffer.from(base64, "base64").toString("utf8");
}
function signToken(user) {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadObj = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS
  };
  const payload = base64UrlEncode(JSON.stringify(payloadObj));
  const data = `${header}.${payload}`;
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${data}.${sig}`;
}
function verifyToken(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, payload, sig] = parts;
    const data = `${header}.${payload}`;
    const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(base64UrlDecode(payload));
    if (!decoded || typeof decoded.exp !== "number" || decoded.exp < Date.now()) {
      return null;
    }
    if (!decoded.sub || !decoded.email || decoded.role !== "fan" && decoded.role !== "admin") {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}
function extractBearerUser(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  return verifyToken(token);
}
function requireAuth(req, res, next) {
  const user = extractBearerUser(req);
  if (!user) {
    res.status(401).json({ error: "Authentication required. Please sign in." });
    return;
  }
  req.user = user;
  next();
}
function requireAdmin(req, res, next) {
  const user = extractBearerUser(req);
  if (!user) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  if (user.role !== "admin") {
    res.status(403).json({ error: "Forbidden: admin role required for this action." });
    return;
  }
  req.user = user;
  next();
}
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
export {
  extractBearerUser,
  hashPassword,
  isValidEmail,
  requireAdmin,
  requireAuth,
  signToken,
  toPublicUser,
  verifyPassword,
  verifyToken
};
