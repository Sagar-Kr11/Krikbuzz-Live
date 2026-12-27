import express from "express";
import { WebSocketServer } from "ws";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { play, buckets, points } from "./game.js";
import { comment, ask, toxic } from "./ai.js";
const env = process.env,
  secret = env.JWT_SECRET || randomBytes(48).toString("hex");
if (env.NODE_ENV === "production" && (!env.JWT_SECRET || secret.length < 32))
  throw Error("Set a strong JWT_SECRET");
const db = new DatabaseSync(env.DATABASE_PATH || "match.db");
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,name TEXT,hash TEXT,role TEXT);
CREATE TABLE IF NOT EXISTS matches(id TEXT PRIMARY KEY,title TEXT);
INSERT OR IGNORE INTO matches VALUES('demo','India vs Australia');
CREATE TABLE IF NOT EXISTS balls(matchId TEXT,seq INTEGER,data TEXT,PRIMARY KEY(matchId,seq));
CREATE TABLE IF NOT EXISTS predictions(userId INTEGER,matchId TEXT,innings INTEGER,over INTEGER,bucket TEXT,points INTEGER,PRIMARY KEY(userId,matchId,innings,over));
CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY, userId INTEGER,matchId TEXT,text TEXT,time INTEGER);`);
const sql = (q) => db.prepare(q);
for (const [email, password, role] of [
  [env.ADMIN_EMAIL, env.ADMIN_PASSWORD, "admin"],
  ["fan@example.test", env.FAN_PASSWORD, "fan"],
]) {
  if (email && password)
    sql("INSERT OR IGNORE INTO users VALUES(NULL,?,?,?,?)").run(
      email.toLowerCase(),
      role,
      bcrypt.hashSync(password, 12),
      role,
    );
}
const hub = new WebSocketServer({ noServer: true, maxPayload: 1024 });
function send(client, event) {
  if (client.readyState === 1) client.send(JSON.stringify(event));
}
function broadcast(event) {
  for (const client of hub.clients) send(client, event);
}
const board = () =>
  sql(
    "SELECT userId,name, sum(coalesce(points,0)) points,count(points) played FROM predictions JOIN users ON users.id=userId GROUP BY userId ORDER BY points DESC,userId",
  ).all();
let last = JSON.parse(
  sql("SELECT data FROM balls ORDER BY seq DESC LIMIT 1").get()?.data || "null",
);
const insert = sql("INSERT INTO balls VALUES('demo',?,?)");
let nextCommentAt = 0;
function deliver(seed = false) {
  const b = play(last?.score, (last?.seq || 0) + 1);
  if (seed) b.timestamp -= seed * 2600;
  db.exec("BEGIN");
  try {
    insert.run(b.seq, JSON.stringify(b));
    if (b.endOver || b.score.done) {
      for (const bucket of buckets)
        sql(
          "UPDATE predictions SET points=? WHERE innings=? AND over=? AND bucket=?",
        ).run(points(bucket, b.score.overRuns), b.innings, b.over, bucket);
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  last = b;
  if (seed) return;
  broadcast(b);
  if (b.endOver || b.score.done) broadcast({ type: "board", rows: board() });
  if (!env.LLM_API_KEY || Date.now() < nextCommentAt) return;
  nextCommentAt =
    Date.now() +
    1000 * Math.max(0, Number(env.COMMENTARY_INTERVAL_SECONDS || 0));
  setImmediate(async () => {
    const line = await comment(b);
    if (line !== b.commentary) {
      b.commentary = line;
      sql("UPDATE balls SET data=? WHERE seq=?").run(JSON.stringify(b), b.seq);
      broadcast({ type: "commentary", seq: b.seq, commentary: line });
    }
  });
}
if (!last) for (let i = 198; i; i--) deliver(i);
const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set(
    "Content-Security-Policy",
    "default-src 'self'; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  );
  next();
});
app.use(express.static("public"), express.json({ limit: "8kb" }));
const fail = (res, status, error) => res.status(status).json({ error });
app.get("/api/health", (req, res) => res.json({ status: "ok" }));
const clean = (v, max) =>
  typeof v === "string" && v.trim().length <= max ? v.trim() : "";
app.post(["/api/auth/signup", "/api/auth/login"], async (req, res) => {
  const { email, password, name } = req.body || {},
    mail = clean(email, 254).toLowerCase(),
    label = clean(name, 32);
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ||
    typeof password !== "string" ||
    password.length < 6 ||
    Buffer.byteLength(password) > 72
  )
    return fail(res, 400, "Enter a valid email and a password of 6–72 bytes.");
  const signup = /signup\/?$/i.test(req.path);
  if (signup) {
    if (!label) return fail(res, 400, "Enter a name.");
    const hash = await bcrypt.hash(password, 11);
    if (
      !sql("INSERT OR IGNORE INTO users VALUES(NULL,?,?,?,'fan')").run(
        mail,
        label,
        hash,
      ).changes
    )
      return fail(res, 409, "Email already registered.");
  }
  const found = sql("SELECT * FROM users WHERE email=?").get(mail);
  if (!found || (!signup && !(await bcrypt.compare(password, found.hash))))
    return fail(res, 401, "Incorrect email or password.");
  const { hash, ...user } = found;
  res.json({
    user,
    token: jwt.sign({ id: user.id }, secret, { expiresIn: "7d" }),
  });
});
function auth(req, res, next) {
  try {
    const { id } = jwt.verify(
      req.get("authorization")?.match(/^Bearer (.+)$/)?.[1],
      secret,
      { algorithms: ["HS256"] },
    );
    req.user = sql("SELECT id,name,role FROM users WHERE id=?").get(id);
  } catch {}
  if (!req.user) return fail(res, 401, "Please sign in again.");
  next();
}
const root = "/api/matches/demo";
app.get("/api/matches", (req, res) =>
  res.json([
    {
      ...sql("SELECT * FROM matches").get(),
      status: "live",
      ai: Boolean(env.LLM_API_KEY),
      seq: last.seq,
      score: last.score,
    },
  ]),
);
function since(value = "0") {
  return /^\d+$/.test(value) && Number.isSafeInteger(+value) ? +value : -1;
}
app.get(root + "/balls", async (req, res) => {
  const n = since(req.query.since);
  if (n < 0) return fail(res, 400, "Invalid sequence");
  res.type("json").write('{"balls":[');
  let first = true;
  let cursor = n;
  const end = last.seq;
  while (cursor < end && !res.destroyed) {
    const rows = sql(
      "SELECT seq,data FROM balls WHERE seq>? AND seq<=? ORDER BY seq LIMIT 64",
    ).all(cursor, end);
    if (!rows.length) break;
    cursor = rows.at(-1).seq;
    if (!res.write((first ? "" : ",") + rows.map((r) => r.data).join(",")))
      await new Promise((resolve) => {
        const resume = () => {
          res.off("drain", resume);
          res.off("close", resume);
          resolve();
        };
        res.once("drain", resume);
        res.once("close", resume);
      });
    first = false;
    await new Promise((resolve) => setImmediate(resolve));
  }
  res.end("]}");
});
app.get(root + "/leaderboard", (req, res) => res.json(board()));
app.get(root + "/mine", auth, (req, res) =>
  res.json(
    sql(
      "SELECT * FROM predictions WHERE userId=? ORDER BY innings DESC,over DESC LIMIT 25",
    ).all(req.user.id),
  ),
);
app.post(root + "/predictions", auth, (req, res) => {
  const { innings, over, bucket } = req.body || {};
  if (
    !Number.isInteger(innings) ||
    !Number.isInteger(over) ||
    over < 1 ||
    over > 20 ||
    !buckets.includes(bucket)
  )
    return fail(res, 400, "Invalid prediction.");
  if (!(
    (innings === last.innings && !last.score.done && over > last.over) ||
    (innings === last.innings + 1 && (last.score.done || last.over === 20))
  ))
    return fail(res, 409, "Over locked. Pick the next over.");
  if (
    !sql("INSERT OR IGNORE INTO predictions VALUES(?,'demo',?,?,?,NULL)").run(
      req.user.id,
      innings,
      over,
      bucket,
    ).changes
  )
    return fail(res, 409, "Already predicted.");
  const rows = board();
  res.json({ innings, over, bucket, points: null, rows });
  broadcast({ type: "board", userId: req.user.id, rows });
});
app.post(root + "/simulate", auth, (req, res) => {
  if (req.user.role !== "admin") return fail(res, 403, "Admin only.");
  deliver();
  res.json(last);
});
app.post(root + "/ask", async (req, res) => {
  const q = clean(req.body?.question, 240);
  if (!q) return fail(res, 400, "Enter a question.");
  res.json({ answer: await ask(q, last.score) });
});
const chat = () =>
  sql(
    "SELECT chat.id,name,userId,text,time FROM chat JOIN users ON users.id=userId ORDER BY chat.id DESC LIMIT 50",
  )
    .all()
    .reverse();
app.post(root + "/chat", auth, async (req, res) => {
  const text = clean(req.body?.text, 300),
    { id, name } = req.user;
  if (!text) return fail(res, 400, "Enter 1–300 characters.");
  if (await toxic(text))
    return fail(res, 422, "Please keep the chat respectful.");
  const time = Date.now();
  if (
    sql("SELECT count(*) n FROM chat WHERE userId=? AND time>?").get(
      id,
      time - 10000,
    ).n >= 5
  )
    return fail(res, 429, "Slow down. Five messages per 10 seconds.");
  const row = sql("INSERT INTO chat VALUES(NULL,?,'demo',?,?)").run(
    id,
    text,
    time,
  );
  const msg = {
    type: "chat",
    id: row.lastInsertRowid,
    userId: id,
    name,
    text,
    time,
  };
  broadcast(msg);
  res.json(msg);
});
app.use((err, req, res, next) =>
  fail(res, err.status || 500, "Request failed."),
);
const server = app.listen(Number(env.PORT || 3000), "0.0.0.0", () => {
  const url = "http://localhost:" + server.address().port;
  console.log("Ready", server.address().port);
  if (process.env.KRIKBUZZ_OPEN === "1" && process.platform === "win32") {
    console.log("Open " + url + " and keep this window running.");
    import("node:child_process").then(({ execFile }) =>
      execFile("rundll32.exe", ["url.dll,FileProtocolHandler", url], () => {}),
    );
  }
});
server.on("upgrade", (req, socket, head) => {
  let u;
  try {
    u = new URL(req.url, "http://localhost");
  } catch {
    return socket.destroy();
  }
  const n = since(u.searchParams.get("since") ?? "0");
  if (
    u.pathname != "/ws" ||
    u.searchParams.get("matchId") !== "demo" ||
    n < 0 ||
    n > last.seq
  )
    return socket.destroy();
  hub.handleUpgrade(req, socket, head, (ws) => {
    // Private high-water mark. Yield between chunks and catch up before joining live fanout.
    hub.clients.delete(ws);
    let cursor = n;
    function replay() {
      if (ws.readyState !== 1) return;
      if (ws.bufferedAmount > 500000) return setTimeout(replay, 30);
      for (const row of sql(
        "SELECT seq,data FROM balls WHERE seq>? ORDER BY seq LIMIT 64",
      ).all(cursor)) {
        ws.send(row.data);
        cursor = row.seq;
      }
      if (cursor < last.seq) return setImmediate(replay);
      hub.clients.add(ws);
      send(ws, { type: "ready", rows: board(), messages: chat() });
    }
    replay();
  });
});
setInterval(() => deliver(), 50000);
setInterval(() => {
  for (const ws of hub.clients) {
    if (ws.bufferedAmount > 2000000 || ws.stale) ws.terminate();
    else {
      ws.stale = true;
      ws.once("pong", () => (ws.stale = false));
      ws.ping();
    }
  }
}, 30000);
