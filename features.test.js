import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { JSDOM } from "jsdom";
import WebSocket from "ws";
const html = readFileSync("public/index.html", "utf8"),
  js = readFileSync("public/app.js", "utf8");
async function wait(check, reason) {
  for (let i = 0; i < 150; i++) {
    if (check()) return;
    await delay(25);
  }
  assert.fail(reason);
}
async function serve(t, db = ":memory:") {
  const child = spawn(process.execPath, ["server.js"], {
    env: {
      ...process.env,
      PORT: "0",
      DATABASE_PATH: db,
      JWT_SECRET: randomUUID(),
      ADMIN_PASSWORD: "",
      FAN_PASSWORD: "",
      LLM_API_KEY: "",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const port = String((await once(child.stdout, "data"))[0])
    .trim()
    .split(" ")
    .at(-1);
  return { child, url: "http://127.0.0.1:" + port };
}
function ui(t, url, setup = () => {}) {
  const { window: w } = new JSDOM(html, {
    url,
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const sockets = [];
  w.WebSocket = class extends WebSocket {
    constructor(...a) {
      super(...a);
      sockets.push(this);
    }
  };
  w.TextEncoder = TextEncoder;
  w.AbortSignal = AbortSignal;
  w.fetch = (path, opts) => fetch(new URL(path, url), opts);
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const $ = (s) => w.document.querySelector(s),
    click = (s) => $(s).click();
  setup(w);
  w.eval(js);
  t.after(() => {
    for (const ws of sockets) {
      ws.onclose = null;
      ws.close();
    }
    w.close();
  });
  const action = (a) => click('[data-action="' + a + '"]');
  function signup() {
    action("account");
    click("#auth [data-action=signup]");
  }
  function submit(email, password, name) {
    const fields = $("#auth").elements;
    if (name !== undefined) fields.namedItem("name").value = name;
    fields.namedItem("email").value = email;
    fields.namedItem("password").value = password;
    click("#auth [type=submit]");
  }
  return { w, $, click, action, signup, submit, sockets };
}
for (const restricted of [false, true])
  test(
    "Signup and sign-in with " +
      (restricted ? "blocked" : "normal") +
      " storage",
    async (t) => {
      const { url } = await serve(t);
      const { signup, submit, action, $, click } = ui(t, url, (w) => {
        if (restricted)
          Object.defineProperty(w, "localStorage", {
            get() {
              throw new Error("storage blocked");
            },
          });
      });
      const email = "fan@sample.test",
        password = randomUUID();
      click("#register");
      submit(email, password, "Test Fan");
      await wait(() => $("#account").textContent === "Test Fan", "signup");
      action("account");
      action("logout");
      assert.equal($("#account").textContent, "Sign in");
      signup();
      submit(email.toUpperCase(), password, "Test Fan");
      await wait(
        () => $("#auth [role=alert]").textContent.includes("registered"),
        "duplicate account",
      );
      action("login");
      submit(email, password);
      await wait(
        () => $("#account").textContent === "Test Fan",
        "returning fan",
      );
    },
  );
test("Scorecard, commentary, predictions, leaderboard, chat, Ask, reconnect", async (t) => {
  const { url } = await serve(t);
  const { signup, submit, action, $, click, sockets } = ui(t, url);
  await wait(() => $("#connection").textContent === "Live", "live");
  click("#tabs button:nth-child(2)");
  assert.ok($("#stats h2"));
  click("#tabs button:nth-child(3)");
  assert.ok($("#balls .delivery"));
  assert.equal($("#feed").hidden, false);
  if (!$("#older").hidden) {
    action("older");
    assert.ok($("#balls").children.length > 10);
  }
  click("#tabs button:nth-child(4)");
  assert.match($("#stats").textContent, /Wankhede/);
  click("#tabs button");
  assert.ok($(".recent"));
  signup();
  submit("second@sample.test", randomUUID(), "Second");
  await wait(() => $("#account").textContent === "Second", "signup");
  action("pick");
  await wait(() => $("#options .chosen"), "saved pick");
  action("rank");
  assert.match($("#modal").textContent, /Second/);
  action("close");
  const input = $("#compose input");
  input.value = "Nice shot <b>six</b>";
  click("[aria-label=Send]");
  await wait(
    () => $("#messages").textContent.includes("<b>six</b>"),
    "escaped fan chat",
  );
  input.value = "you idiot";
  click("[aria-label=Send]");
  await wait(
    () => $("#toast").textContent.includes("respectful"),
    "moderation",
  );
  action("ask");
  action("prompt");
  await wait(() => $("#messages").textContent.includes("leads"), "ask");
  action("chat");
  sockets[0].close();
  await wait(
    () => sockets.length > 1 && $("#connection").textContent === "Live",
    "reconnect",
  );
});
test("Validation, restricted writes, stale data, speech and alerts adapters", async (t) => {
  const { url } = await serve(t);
  let alerts = 0;
  const { w, click, $, action, submit } = ui(t, url, (w) => {
    w.localStorage.setItem("session", "broken JSON");
    w.Storage.prototype.setItem = () => {
      throw Error("quota exceeded");
    };
    w.SpeechRecognition = class {
      start() {
        this.onresult({ results: [[{ transcript: "How many wickets?" }]] });
      }
    };
    w.Notification = {
      requestPermission: async () => {
        alerts++;
        return "granted";
      },
      permission: "granted",
    };
    Object.defineProperty(w.navigator, "serviceWorker", {
      value: {
        register: async () => {},
        ready: Promise.resolve({ showNotification: async () => {} }),
      },
    });
  });
  click("#register");
  const password = randomUUID();
  for (const [email, pw, name, reason] of [
    ["a@example.test", password, " ", "display name"],
    ["bad", password, "A", "valid email"],
    ["a@example.test", "x", "A", "6 characters"],
    ["a@example.test", "🙂".repeat(20), "A", "72 bytes"],
  ]) {
    submit(email, pw, name);
    assert.ok($("#auth [role=alert]").textContent.includes(reason));
  }
  submit("fan3@example.test", password, "Third");
  await wait(() => $("#account").textContent === "Third", "quota signup");
  action("ask");
  action("mic");
  assert.equal($("#compose input").value, "How many wickets?");
  click("[aria-label=Send]");
  await wait(
    () => $("#messages").textContent.includes("wickets lost"),
    "voice query",
  );
  action("alerts");
  await wait(() => $(".bell-ring"), "alerts on");
  action("alerts");
  assert.equal(alerts, 1);
  assert.ok(!$(".bell-ring"));
});
test("Account survives server restart. Invalid credentials and expired sessions fail.", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "krik-"));
  const db = join(dir, "match.db");
  const email = "persistent@sample.test",
    password = randomUUID();
  const post = async (url, kind, pass) =>
    fetch(url + "/api/auth/" + kind, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: pass, name: "Saved" }),
    });
  const a = await serve(t, db);
  const account = await (await post(a.url, "signup", password)).json();
  assert.equal(account.user.role, "fan");
  assert.equal(account.user.hash, undefined);
  a.child.kill();
  await once(a.child, "exit");
  const b = await serve(t, db);
  try {
    assert.equal((await post(b.url, "login", randomUUID())).status, 401);
    assert.equal((await post(b.url, "login", password)).status, 200);
    assert.equal(
      (
        await fetch(b.url + "/api/matches/demo/mine", {
          headers: { Authorization: "Bearer " + account.token },
        })
      ).status,
      401,
    );
  } finally {
    b.child.kill();
    await once(b.child, "exit");
    rmSync(dir, { recursive: true, force: true });
  }
});
test("A file opened directly provides startup instructions", (t) => {
  const { $ } = ui(t, "file:///public/index.html");
  assert.match($("body").textContent, /Start-Windows/);
});
test("Offline score recovery with cached data and no server", async (t) => {
  const { url } = await serve(t);
  const [m] = await (await fetch(url + "/api/matches")).json();
  const { balls } = await (
    await fetch(url + "/api/matches/demo/balls?since=" + (m.seq - 25))
  ).json();
  const { $ } = ui(t, url, (w) => {
    w.localStorage.setItem("historyBalls", JSON.stringify(balls));
    w.fetch = async () => {
      throw Error("offline");
    };
  });
  await wait(() => $("#connection").textContent === "Offline", "offline");
  assert.ok($("#scores").textContent.includes(balls.at(-1).score.overs));
  assert.ok($("#stats table"));
});
test("Provider selection, invalid model output, moderation and fallback", async (t) => {
  const { comment, ask, toxic } = await import("./ai.js");
  const { play } = await import("./game.js");
  const b = play(null, 1, "4");
  const original = process.env.LLM_API_KEY;
  process.env.LLM_API_KEY = randomUUID();
  t.after(() => {
    if (original === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = original;
  });
  let content = "1";
  t.mock.method(globalThis, "fetch", async () => ({
    json: async () => ({ choices: [{ message: { content } }] }),
  }));
  assert.match(await comment(b), /Four more/);
  assert.equal(await toxic("check this message"), true);
  content = "999 invented";
  assert.equal(await comment(b), b.commentary);
  assert.match(await ask("What is the score?", b.score), /4\/0/);
  assert.match(await ask("Who will win?", b.score), /Sorry/);
});
test("Missing API gives a useful error and retry stays available", async (t) => {
  const { click, $, submit } = ui(t, "http://localhost", (w) => {
    w.fetch = async () =>
      new Response("<html>Static host</html>", {
        headers: { "Content-Type": "text/html" },
      });
  });
  click("#register");
  submit("test@sample.test", randomUUID(), "Fan");
  await wait(
    () => $("#auth [role=alert]").textContent.includes("API unavailable"),
    "missing server notice",
  );
  assert.equal($("#auth").inert, false);
});
test("Offline signup is paused and resumes with the server", async (t) => {
  const { url } = await serve(t);
  let online = false;
  const { click, $ } = ui(t, url, (w) => {
    const send = w.fetch;
    w.fetch = (path, opts) =>
      online ? send(path, opts) : Promise.reject(Error("offline"));
  });
  await wait(() => $("#connection").textContent === "Offline", "offline");
  click("#register");
  assert.equal($("#auth [type=submit]").disabled, true);
  assert.equal($("#serverNotice").hidden, false);
  online = true;
  await wait(() => $("#connection").textContent === "Live", "reconnected");
  assert.equal($("#auth [type=submit]").disabled, false);
  assert.equal($("#serverNotice").hidden, true);
});
