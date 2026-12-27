import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { play, points } from "./game.js";
import { ask } from "./ai.js";
import WebSocket from "ws";
process.env.LLM_API_KEY = "";
test("Extras, free hit, over, rate, wicket and buckets", async () => {
  let s;
  for (const f of ["Wd", "Nb", "W", "1", "1", "2", "0", "4"])
    s = play(s, 1, f).score;
  assert.equal(s.overs, "1.0");
  assert.equal(s.runs, 10);
  assert.equal(s.rate, "10.00");
  assert.equal(s.wickets, 0);
  s = play(s, 2, "W").score;
  assert.equal(s.wickets, 1);
  assert.deepEqual(
    [5, 6, 10, 11].map((n) => points("0-5", n)),
    [10, 3, 3, 0],
  );
  assert.equal(points("11+", 11), 10);
  assert.match(await ask("who is the top scorer?", s), /leads/);
  assert.match(await ask("Who will win?", s), /Sorry/);
});
test("10000 deliveries across innings preserve scoring identities", () => {
  let s;
  for (let i = 1; i <= 10000; i++) {
    s = play(s, i).score;
    assert.equal(
      Object.values(s.bat).reduce((n, b) => n + b.runs, s.extras),
      s.runs,
    );
    assert.equal(
      Object.values(s.bowl).reduce((n, b) => n + b.balls, 0),
      s.legal,
    );
    assert.equal(
      Object.values(s.bat).filter((b) => !b.out).length,
      s.wickets === 10 ||
        (s.done &&
          s.partnership === 0 &&
          s.wickets &&
          Object.keys(s.bat).length === s.wickets + 1)
        ? 1
        : 2,
    );
  }
});
test(
  "REST, roles, moderation, predictions, replay and 50 live clients",
  { timeout: 20000 },
  async (t) => {
    const password = randomUUID(),
      email = "admin@example.test";
    const child = spawn(process.execPath, ["server.js"], {
      env: {
        ...process.env,
        JWT_SECRET: randomUUID(),
        ADMIN_EMAIL: email,
        ADMIN_PASSWORD: password,
        DATABASE_PATH: ":memory:",
        PORT: "0",
        LLM_API_KEY: "",
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    t.after(() => child.kill());
    const port = String((await once(child.stdout, "data"))[0])
      .trim()
      .split(" ")
      .at(-1);
    const origin = "http://127.0.0.1:" + port;
    async function call(path, body, token, status = 200) {
      const res = await fetch(
        origin + "/api/" + (path.startsWith("/") ? "matches/demo" : "") + path,
        {
          method: body ? "POST" : "GET",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
          },
          body: body && JSON.stringify(body),
        },
      );
      assert.equal(res.status, status, path);
      return res.json();
    }
    assert.deepEqual(await call("health"), { status: "ok" });
    const fan = await call("auth/signup", {
      email: "user@example.test",
      password,
      name: "Test",
      role: "admin",
    });
    assert.equal(fan.user.role, "fan");
    const token = fan.token,
      admin = (await call("auth/login", { email, password })).token;
    await call("/simulate", {}, null, 401);
    await call("/simulate", {}, token, 403);
    await call("/simulate", {}, admin);
    await call("/chat", { text: "you idiot" }, token, 422);
    for (let i = 0; i < 5; i++) await call("/chat", { text: "Great!" }, token);
    await call("/chat", { text: "Great!" }, token, 429);
    assert.match(
      (await call("/ask", { question: "Who is the top scorer?" })).answer,
      /leads/,
    );
    const [match] = await call("matches");
    const { balls } = await call("/balls?since=" + (match.seq - 5));
    assert.deepEqual(
      balls.slice(0, 5).map((b) => b.seq),
      [4, 3, 2, 1, 0].map((i) => match.seq - i),
    );
    const b = balls.at(-1);
    const pick = {
      innings: b.innings + Number(b.score.done || b.over === 20),
      over: b.score.done || b.over === 20 ? 1 : b.over + 1,
      bucket: "6-10",
    };
    await call(
      "/predictions",
      { ...pick, innings: b.innings, over: b.over },
      token,
      409,
    );
    await call("/predictions", pick, token);
    await call("/predictions", pick, token, 409);
    assert.equal((await call("/leaderboard"))[0].userId, fan.user.id);
    const delays = await Promise.all(
      Array.from(
        { length: 50 },
        () =>
          new Promise((resolve, reject) => {
            let cursor = b.seq - 5,
              live = false,
              count = 0,
              max = 0;
            const ws = new WebSocket(
              origin.replace("http", "ws") + "/ws?matchId=demo&since=" + cursor,
            );
            ws.on("error", reject);
            ws.on("message", (raw) => {
              const m = JSON.parse(raw);
              if (m.type === "ready") {
                if (cursor < b.seq) reject(Error("missing replay"));
                live = true;
              }
              if (m.type !== "ball") return;
              if (m.seq !== ++cursor) reject(Error("sequence mismatch"));
              if (live) {
                max = Math.max(max, Date.now() - m.timestamp);
                if (++count === 3) {
                  resolve(max);
                  ws.close();
                }
              }
            });
          }),
      ),
    );
    console.log("Worst local delay, ms:", Math.max(...delays));
    assert.ok(Math.max(...delays) < 1000);
    const ws = new WebSocket(
      origin.replace("http", "ws") + "/ws?matchId=demo&since=" + b.seq,
    );
    const received = new Promise((resolve) =>
      ws.on("message", (raw) => {
        const m = JSON.parse(raw);
        if (m.type === "ready") call("/chat", { text: "Welcome" }, admin);
        if (m.type === "chat") resolve(m.text);
      }),
    );
    assert.equal(await received, "Welcome");
    ws.close();
    // Advance to a fresh first innings with ample wickets and balls left.
    let event = await call("/simulate", {}, admin);
    while (event.score.target || event.over > 1)
      event = await call("/simulate", {}, admin);
    const bet = { innings: event.innings, over: 2, bucket: "11+" };
    await call("/predictions", bet, admin);
    do {
      event = await call("/simulate", {}, admin);
    } while (event.over < 2 || (!event.endOver && !event.score.done));
    const [graded] = await call("/mine", undefined, admin);
    assert.equal(graded.points, points(bet.bucket, event.score.overRuns));
  },
);
