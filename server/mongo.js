import dns from "dns";
let currentStatus = {
  configured: false,
  connected: false,
  mode: "local-persistent",
  note: "MONGODB_URI not set \u2014 using atomic local persistent store (data/krikbuzz-store.json)."
};
async function initMongoConnection() {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    return currentStatus;
  }
  try {
    if (uri.startsWith("mongodb+srv://")) {
      const parsed = new URL(uri);
      const srvHost = `_mongodb._tcp.${parsed.hostname}`;
      try {
        await dns.promises.resolveSrv(srvHost);
      } catch (dnsErr) {
        const code = dnsErr?.code || "DNS_ERROR";
        currentStatus = {
          configured: true,
          connected: false,
          mode: "local-persistent",
          note: `MongoDB SRV DNS lookup failed (${code}) for ${srvHost}. Restricted networks often block DNS SRV queries; use a standard non-SRV mongodb:// URI or allow UDP/TCP port 53. Falling back gracefully to atomic local store.`
        };
        console.warn("[mongo]", currentStatus.note);
        return currentStatus;
      }
    }
    const moduleName = "mongodb";
    const mongodb = await import(
      /* @vite-ignore */
      moduleName
    ).catch(() => null);
    if (!mongodb || !mongodb.MongoClient) {
      currentStatus = {
        configured: true,
        connected: false,
        mode: "local-persistent",
        note: 'MONGODB_URI is configured and reachable, but the optional "mongodb" npm package is not installed. Run `npm install mongodb` to enable live MongoDB persistence; using local persistent store for now.'
      };
      console.info("[mongo]", currentStatus.note);
      return currentStatus;
    }
    const client = new mongodb.MongoClient(uri, { serverSelectionTimeoutMS: 4e3 });
    await client.connect();
    await client.db().command({ ping: 1 });
    currentStatus = {
      configured: true,
      connected: true,
      mode: "mongodb",
      note: "Connected to MongoDB successfully."
    };
    console.log("[mongo]", currentStatus.note);
    return currentStatus;
  } catch (err) {
    currentStatus = {
      configured: true,
      connected: false,
      mode: "local-persistent",
      note: `MongoDB connection unavailable (${err?.message || "unknown error"}). Falling back cleanly to atomic local store.`
    };
    console.warn("[mongo]", currentStatus.note);
    return currentStatus;
  }
}
function getMongoStatus() {
  return currentStatus;
}
export {
  getMongoStatus,
  initMongoConnection
};
