import net from "net";
class InMemoryPubSubAdapter {
  mode = "memory";
  listeners = /* @__PURE__ */ new Map();
  async publish(channel, payload) {
    const handlers = this.listeners.get(channel);
    if (!handlers) return;
    for (const h of handlers) {
      h(channel, payload);
    }
  }
  async subscribe(channel, handler) {
    let set = this.listeners.get(channel);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.listeners.set(channel, set);
    }
    set.add(handler);
  }
  async close() {
    this.listeners.clear();
  }
}
class RedisPubSubAdapter {
  mode = "redis";
  pubSocket = null;
  subSocket = null;
  handlers = /* @__PURE__ */ new Map();
  buffer = "";
  fallback = new InMemoryPubSubAdapter();
  connected = false;
  host;
  port;
  password;
  constructor(redisUrl) {
    const parsed = new URL(redisUrl);
    this.host = parsed.hostname || "127.0.0.1";
    this.port = Number(parsed.port || 6379);
    this.password = parsed.password ? decodeURIComponent(parsed.password) : void 0;
    this.connect();
  }
  encodeCommand(args) {
    let out = `*${args.length}\r
`;
    for (const arg of args) {
      const len = Buffer.byteLength(arg, "utf8");
      out += `$${len}\r
${arg}\r
`;
    }
    return out;
  }
  connect() {
    try {
      this.pubSocket = net.createConnection({ host: this.host, port: this.port });
      this.subSocket = net.createConnection({ host: this.host, port: this.port });
      const onError = (err) => {
        console.warn("[pubsub] Redis connection issue, falling back to in-memory fan-out:", err.message);
        this.connected = false;
      };
      this.pubSocket.on("error", onError);
      this.subSocket.on("error", onError);
      this.pubSocket.on("connect", () => {
        if (this.password) {
          this.pubSocket?.write(this.encodeCommand(["AUTH", this.password]));
        }
        this.connected = true;
      });
      this.subSocket.on("connect", () => {
        if (this.password) {
          this.subSocket?.write(this.encodeCommand(["AUTH", this.password]));
        }
        for (const ch of this.handlers.keys()) {
          this.subSocket?.write(this.encodeCommand(["SUBSCRIBE", ch]));
        }
      });
      this.subSocket.on("data", (chunk) => {
        this.buffer += chunk.toString("utf8");
        this.drainMessages();
      });
    } catch {
      this.connected = false;
    }
  }
  drainMessages() {
    while (this.buffer.length > 0) {
      const start = this.buffer.indexOf("*3\r\n$7\r\nmessage\r\n");
      if (start === -1) {
        if (this.buffer.length > 4096) this.buffer = this.buffer.slice(-512);
        return;
      }
      if (start > 0) this.buffer = this.buffer.slice(start);
      const lines = this.buffer.split("\r\n");
      if (lines.length < 7) return;
      const channel = lines[4];
      const payloadLen = Number(lines[5]?.slice(1));
      if (!Number.isFinite(payloadLen)) {
        this.buffer = this.buffer.slice(18);
        continue;
      }
      const payload = lines[6];
      if (payload === void 0 || Buffer.byteLength(payload, "utf8") < payloadLen) return;
      const consumed = lines.slice(0, 7).join("\r\n").length + 2;
      this.buffer = this.buffer.slice(consumed);
      const set = this.handlers.get(channel);
      if (set) {
        for (const h of set) h(channel, payload);
      }
    }
  }
  async publish(channel, payload) {
    if (this.connected && this.pubSocket && !this.pubSocket.destroyed) {
      this.pubSocket.write(this.encodeCommand(["PUBLISH", channel, payload]));
      return;
    }
    await this.fallback.publish(channel, payload);
  }
  async subscribe(channel, handler) {
    let set = this.handlers.get(channel);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.handlers.set(channel, set);
      if (this.subSocket && !this.subSocket.destroyed) {
        this.subSocket.write(this.encodeCommand(["SUBSCRIBE", channel]));
      }
    }
    set.add(handler);
    await this.fallback.subscribe(channel, handler);
  }
  async close() {
    this.pubSocket?.destroy();
    this.subSocket?.destroy();
    await this.fallback.close();
  }
}
function createPubSub() {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (redisUrl && redisUrl.startsWith("redis://")) {
    return new RedisPubSubAdapter(redisUrl);
  }
  return new InMemoryPubSubAdapter();
}
export {
  InMemoryPubSubAdapter,
  RedisPubSubAdapter,
  createPubSub
};
