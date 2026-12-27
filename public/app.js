const $ = (s) => document.querySelector(s),
  esc = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function store(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
let notifyWickets = read("alerts", "off") === "on";
let session = read("session", null),
  historyBalls = read("historyBalls", []),
  board = [],
  mine = [],
  messages = [],
  answers = [],
  tab = "Live",
  mode = "chat",
  limit = 10,
  socket,
  lastTime,
  toastTimer;
if (!session?.token || !session?.user?.id) session = null;
if (
  !Array.isArray(historyBalls) ||
  !historyBalls.every((b) => b?.score?.bat && Number.isInteger(b.seq))
)
  historyBalls = [];
const latest = () => historyBalls.at(-1),
  state = () => latest()?.score;
const base = "/api/matches/demo";
function toast(t) {
  clearTimeout(toastTimer);
  $("#toast").textContent = t;
  toastTimer = setTimeout(() => ($("#toast").textContent = ""), 3500);
}
async function api(path, body) {
  const who = session;
  let res;
  try {
    res = await fetch(path.startsWith("/api") ? path : base + path, {
      signal: window.AbortSignal?.timeout?.(12000),
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(session ? { Authorization: "Bearer " + session.token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Error(
      "Cannot reach the Krikbuzz server. Check your connection and make sure the server is running.",
    );
  }
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw Error(
      "API unavailable. Start the Node server and open its address instead of a static preview.",
    );
  const data = await res.json();
  if (
    res.status === 401 &&
    who &&
    who === session &&
    !path.startsWith("/api/auth/")
  ) {
    session = null;
    store("session", null);
    mine = [];
    render();
  }
  if (!res.ok)
    throw Object.assign(Error(data.error || "Request failed"), {
      status: res.status,
    });
  return data;
}
let mineVersion = 0;
async function loadMine() {
  if (session)
    try {
      const version = ++mineVersion,
        user = session,
        rows = await api("/mine");
      if (user !== session || version !== mineVersion) return;
      mine = rows;
      predict();
    } catch (e) {
      toast(e.message);
    }
}
function team(name, flag, score, overs) {
  return (
    '<div class="team"><img src="/' +
    flag +
    '.svg" alt=""><div><strong>' +
    name +
    "</strong><b>" +
    score +
    "</b> <small>" +
    overs +
    "</small></div></div>"
  );
}
function render() {
  $("#register").hidden = !!session;
  $("#account").textContent = session?.user.name || "Sign in";
  const s = state();
  if (!s) return;
  const first = historyBalls.findLast(
    (b) => b.innings === s.innings - 1,
  )?.score;
  const total = s.runs + "/" + s.wickets,
    overs = "(" + s.overs + ")",
    need = s.target - s.runs,
    left = 120 - s.legal;
  const status = !s.target
    ? s.done
      ? "India need " + (s.runs + 1) + " to win"
      : "Australia batting first"
    : s.done
      ? need <= 0
        ? "India won by " + (10 - s.wickets) + " wickets"
        : need === 1
          ? "Match tied"
          : "Australia won by " + (need - 1) + " runs"
      : "India need " + need + " runs from " + left + " balls";
  $("#scores").innerHTML =
    '<div class="teams">' +
    team(
      "India",
      "in",
      s.target ? total : "Yet to bat",
      s.target ? overs : "",
    ) +
    '<div class="vs">VS</div>' +
    team(
      "Australia",
      "au",
      s.target ? s.target - 1 + "/" + (first?.wickets ?? "–") : total,
      s.target ? "(" + (first?.overs || "20.0") + ")" : overs,
    ) +
    '</div><div class="status">' +
    status +
    '</div><div class="rates row"><span>CRR <b>' +
    s.rate +
    "</b></span>" +
    (s.target
      ? "<span>RRR <b>" +
        (left && !s.done ? ((need * 6) / left).toFixed(2) : "—") +
        "</b></span><span>Target <b>" +
        s.target +
        "</b></span>"
      : "<span>1st innings</span><span>20 overs</span>") +
    "</div>";
  stats();
  predict();
}
const table = (labels, rows) =>
  "<table><thead><tr>" +
  labels.map((l) => "<th>" + l + "</th>").join("") +
  "</tr></thead><tbody>" +
  rows
    .map(
      (row) =>
        "<tr>" + row.map((cell) => "<td>" + cell + "</td>").join("") + "</tr>",
    )
    .join("") +
  "</tbody></table>";
const dot = (r) => '<span class="dot d' + r + '">' + r + "</span>";
function card(s, full) {
  const batting = Object.entries(s.bat)
    .filter(([name, b]) => full || !b.out)
    .map(([name, b]) => [
      name +
        (name === s.striker && !s.done ? ' <span class="green">*</span>' : "") +
        (full && b.out ? "<small>b " + b.out + "</small>" : ""),
      b.runs,
      b.balls,
      b.fours,
      b.sixes,
      b.balls ? ((100 * b.runs) / b.balls).toFixed(2) : "—",
    ]);
  const bowling = Object.entries(s.bowl)
    .filter(([name]) => full || name === s.bowler)
    .map(([name, b]) => [
      name,
      Math.floor(b.balls / 6) + "." + (b.balls % 6),
      b.maidens,
      b.runs,
      b.wickets,
      b.balls ? ((6 * b.runs) / b.balls).toFixed(2) : "—",
    ]);
  return (
    (full
      ? "<h2>" +
        s.team +
        " · " +
        s.runs +
        "/" +
        s.wickets +
        " (" +
        s.overs +
        ")</h2>"
      : "") +
    table(["Batter", "R", "B", "4s", "6s", "SR"], batting) +
    '<div class="part">Partnership &nbsp;<b>' +
    s.partnership +
    " (" +
    s.pBalls +
    ")</b> &nbsp; · &nbsp; Extras &nbsp;<b>" +
    s.extras +
    "</b></div>" +
    table(["Bowler", "O", "M", "R", "W", "Econ"], bowling) +
    (full
      ? ""
      : '<div class="recent row"><strong>This over</strong>' +
        s.recent.map((b) => dot(b.result)).join("") +
        " <small>= " +
        s.overRuns +
        (s.overRuns === 1 ? " run" : " runs") +
        "</small></div>")
  );
}
function stats() {
  const s = state();
  if (!s) return;
  const full = tab === "Scorecard",
    first =
      s.target && historyBalls.findLast((b) => b.innings === s.innings - 1);
  $("#stats").innerHTML =
    tab === "Commentary"
      ? ""
      : tab === "Match Info"
        ? '<div class="part"><b>India vs Australia · 1st T20I</b><p>Wankhede Stadium, Mumbai</p>India chose to bowl. This simulated match repeats every two innings, with a new delivery every 2.6 seconds.</div>'
        : card(s, full) + (full && first ? card(first.score, true) : "");
  $("#feed").hidden = !["Live", "Commentary"].includes(tab);
  const balls = historyBalls.filter((b) => b.innings === s.innings);
  $("#balls").innerHTML = balls
    .slice(-limit)
    .reverse()
    .map(
      (b) =>
        '<div class="delivery"><b>' +
        (b.over - 1) +
        "." +
        b.ball +
        "</b>" +
        dot(b.result) +
        "<p><strong>" +
        b.bowler +
        " to " +
        b.batter +
        "</strong>" +
        esc(b.commentary) +
        "</p></div>",
    )
    .join("");
  $("#older").hidden = limit >= balls.length;
}
$("#tabs").onclick = (e) => {
  if (e.target.tagName !== "BUTTON") return;
  $("#tabs .active").classList.remove("active");
  e.target.classList.add("active");
  tab = e.target.textContent.trim();
  $("#feed").classList.toggle("commentaryOnly", tab === "Commentary");
  stats();
};
function next() {
  return state().done || latest().over === 20
    ? { innings: state().innings + 1, over: 1 }
    : { innings: state().innings, over: latest().over + 1 };
}
function predict() {
  if (!state()) return;
  const { innings, over } = next(),
    pick = mine.find((p) => p.innings === innings && p.over === over);
  $("#question").innerHTML = pick
    ? "Saved for over <b>" + over + "</b> · " + pick.bucket + " runs"
    : "How many runs in <b>over " + over + "</b>?";
  if (innings !== state().innings)
    $("#question").insertAdjacentText("beforeend", " · Next innings");
  const key = [innings, over, pick?.bucket].join();
  if ($("#options").dataset.key !== key) {
    $("#options").dataset.key = key;
    $("#options").innerHTML = ["0-5", "6-10", "11+"]
      .map(
        (bucket) =>
          '<button data-action="pick" data-value="' +
          bucket +
          '" ' +
          (pick ? "disabled" : "") +
          ' class="' +
          (pick?.bucket === bucket ? "chosen" : "") +
          '">' +
          bucket.replace("-", "–") +
          "</button>",
      )
      .join("");
  }
  $("#points").textContent = session
    ? "Your points: " +
      (board.find((r) => r.userId === session.user.id)?.points || 0)
    : "10 pts exact · 3 pts close";
}
const dialog = $("dialog");
if (!dialog.close) dialog.close = () => dialog.removeAttribute("open");
function modal(html) {
  $("#modal").innerHTML = html;
  $("#modal h2").id = "modal-title";
  if (!dialog.open) {
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
  }
}
function updateAuthAvailability(online) {
  const button = $("#auth [type=submit]");
  if (!button) return;
  button.disabled = !online;
  $("#serverNotice").hidden = online;
}
let apiOffline = false;
function login(signup = false) {
  const previous = $("#auth [name=email]")?.value || "";
  const title = signup ? "Create account" : "Sign in";
  modal(`<h2>${title}</h2><form id="auth" method="post" novalidate>
 ${signup ? '<label>Display name<input required name="name" autocomplete="nickname" maxlength="32" placeholder="Your name"></label>' : ""}
 <label>Email<input required name="email" type="email" autocomplete="username" maxlength="254" placeholder="you@example.com"></label>
 <label>Password<input required name="password" type="password" autocomplete="${signup ? "new-password" : "current-password"}" minlength="6" placeholder="At least 6 characters"></label>
 <p id="serverNotice" role="status" hidden>Signup and sign-in need the running server. On Windows, start Start-Windows.cmd and use the browser window it opens. This page retries automatically.</p><div role="alert"></div><button type="submit">${title}</button>
 <button type="button" data-action="${signup ? "login" : "signup"}">${signup ? "Already registered? Sign in" : "New here? Create account"}</button></form>`);
  updateAuthAvailability(!apiOffline);
  const form = $("#auth"),
    email = form.elements.namedItem("email"),
    password = form.elements.namedItem("password"),
    name = form.elements.namedItem("name");
  email.value = previous;
  const focus = name || (previous ? password : email);
  focus.focus();
  const feedback = form.querySelector("[role=alert]");
  function error(field, message) {
    feedback.textContent = message;
    field.focus();
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (form.inert) return;
    if (signup && !name.value.trim())
      return error(name, "Enter your display name.");
    if (
      !email.validity.valid ||
      !/^\S+@[^@\s]+\.[^@\s]+$/.test(email.value.trim())
    )
      return error(email, "Enter a valid email, such as you@example.com.");
    if (password.value.length < 6)
      return error(password, "Use at least 6 characters for your password.");
    if (new TextEncoder().encode(password.value).length > 72)
      return error(
        password,
        "Password exceeds 72 bytes. Try a shorter password.",
      );
    const payload = Object.fromEntries(new FormData(form));
    feedback.textContent = "";
    const button = form.querySelector("[type=submit]");
    button.textContent = signup ? "Creating account…" : "Signing in…";
    form.inert = true;
    try {
      const result = await api(
        "/api/auth/" + (signup ? "signup" : "login"),
        payload,
      );
      if (!dialog.open || !form.isConnected) return;
      session = result;
      const stored = store("session", session);
      dialog.close();
      render();
      loadMine();
      toast(
        (signup ? "Account created. " : "") +
          "Signed in as " +
          session.user.name +
          (stored ? "" : " · This tab only. Browser storage is unavailable."),
      );
    } catch (err) {
      feedback.textContent =
        err.status === 409
          ? "Email already registered. Use Sign in below with your existing password."
          : err.message;
    } finally {
      form.inert = false;
      button.textContent = title;
    }
  };
}
function rank() {
  modal(
    "<h2>Leaderboard</h2>" +
      (board.length
        ? table(
            ["Fan", "Overs", "Pts"],
            board.map((r, i) => [
              i + 1 + ". " + esc(r.name),
              r.played,
              r.points,
            ]),
          )
        : "<p>Make the first prediction to join the leaderboard.</p>") +
      "<p>Exact bucket +10 · Adjacent +3 · Otherwise 0</p>",
  );
}
function receiveChat(m) {
  if (messages.some((prev) => prev.id === m.id)) return;
  messages.push(m);
  messages = messages.slice(-50);
  if (mode === "chat") chat();
}
function chat() {
  const el = $("#messages"),
    ask = mode === "ask";
  const list = ask
    ? answers
    : messages.length
      ? messages
      : [
          {
            name: "Match host",
            text: "Welcome to India vs Australia! Who’s your pick to win?",
          },
          {
            name: "Krikbuzz Live",
            text: "Predict the next over to earn points. You can also ask about the score or leading batter.",
          },
        ];
  const colors = ["#086e61", "#985814", "#6751c4", "#ba456c"];
  el.innerHTML =
    (ask
      ? '<b class="row"><i class="sparkles"></i>Ask about this innings</b>' +
        ["Who is the top scorer?", "What is the run rate?", "How many wickets?"]
          .map(
            (q) =>
              '<button class="prompt" data-action="prompt">' + q + "</button>",
          )
          .join("")
      : list.length
        ? ""
        : '<div class="empty">No messages yet. Start the conversation about this match.</div>') +
    list
      .map((m) => {
        const c = colors[m.name.charCodeAt(0) % 4];
        return (
          '<div class="msg"><span class="avatar" style="color:' +
          c +
          ";background:" +
          c +
          '19">' +
          esc(m.name.slice(0, 1).toUpperCase()) +
          "</span><div><b>" +
          esc(m.name) +
          "</b><small>" +
          (m.time
            ? new Date(m.time).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })
            : "") +
          "</small><br>" +
          esc(m.text) +
          "</div></div>"
        );
      })
      .join("");
  el.scrollTop = el.scrollHeight;
}
const input = $("#compose input");
const drafts = { chat: "", ask: "" };
$("#compose").onsubmit = async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (mode === "ask" && text.length > 240)
    return toast("Please limit your question to 240 characters.");
  if (!text)
    return toast(mode === "ask" ? "Enter a question." : "Enter a message.");
  if (mode === "chat" && !session) return login();
  input.value = "";
  try {
    if (mode === "ask") {
      const record = { name: "Krikbuzz AI", text: "Checking the scorecard…" };
      answers.push({ name: "You", text }, record);
      chat();
      try {
        record.text = (await api("/ask", { question: text })).answer;
      } catch (err) {
        record.text = err.message;
      }
      chat();
    } else {
      const sent = await api("/chat", { text });
      receiveChat(sent);
    }
  } catch (err) {
    if (mode === "chat" && !input.value) input.value = text;
    else drafts.chat = text;
    toast(err.message);
  }
};
document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  try {
    switch (action) {
      case "home":
        window.scrollTo({ top: 0, behavior: "smooth" });
        $("#tabs button").click();
        break;
      case "predict":
        $("#prediction").scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
        $("#prediction").animate(
          [{ boxShadow: "0 0 0 4px #9769ee88" }, { boxShadow: "none" }],
          1200,
        );
        break;
      case "account":
        session
          ? modal(
              "<h2>" +
                esc(session.user.name) +
                '</h2><button data-action="logout">Sign out</button>',
            )
          : login();
        break;
      case "login":
        login();
        break;
      case "signup":
        login(true);
        break;
      case "logout":
        session = null;
        mine = [];
        store("session", null);
        render();
        dialog.close();
        break;
      case "close":
        dialog.close();
        break;
      case "rank":
        rank();
        break;
      case "older":
        limit += 15;
        stats();
        break;
      case "pick": {
        if (!session) return login();
        const user = session,
          target = next();
        const controls = [...$("#options").children];
        controls.forEach((el) => (el.disabled = true));
        try {
          const before = board;
          const { rows, ...result } = await api("/predictions", {
            ...target,
            bucket: btn.dataset.value,
          });
          if (session !== user) return;
          // An earlier socket update may already have installed newer standings.
          if (
            rows &&
            (board === before || !board.some((r) => r.userId === user.user.id))
          ) {
            board = rows;
            if (dialog.open && $("#modal h2")?.textContent === "Leaderboard")
              rank();
          }
          mineVersion++;
          mine = [
            result,
            ...mine.filter(
              (p) => p.innings !== target.innings || p.over !== target.over,
            ),
          ].slice(0, 25);
          predict();
          toast("Prediction saved for over " + target.over);
        } catch (err) {
          controls.forEach((el) => (el.disabled = false));
          if (err.status === 409) loadMine();
          throw err;
        }
        break;
      }
      case "chat":
      case "ask":
        drafts[mode] = input.value;
        mode = action;
        $("#community .active").classList.remove("active");
        btn.classList.add("active");
        input.value = drafts[mode];
        input.maxLength = mode === "ask" ? 240 : 300;
        input.placeholder =
          mode === "ask" ? "Ask a question…" : "Say something…";
        $("[data-action=mic]").hidden =
          mode !== "ask" ||
          !(window.SpeechRecognition || window.webkitSpeechRecognition);
        chat();
        break;
      case "prompt":
        input.value = btn.textContent;
        $("#compose").requestSubmit();
        break;
      case "mic": {
        const rec = new (
          window.SpeechRecognition || window.webkitSpeechRecognition
        )();
        rec.lang = "en-IN";
        rec.onresult = (e) => (input.value = e.results[0][0].transcript);
        rec.onerror = () => toast("Voice input unavailable");
        rec.start();
        toast("Listening…");
        break;
      }
      case "alerts":
        if (!navigator.serviceWorker || !window.Notification)
          return toast(
            "Wicket alerts need a supported browser on HTTPS or localhost.",
          );
        if (
          !notifyWickets &&
          (await Notification.requestPermission()) !== "granted"
        )
          return toast("Allow browser notifications for wicket alerts.");
        notifyWickets = !notifyWickets;
        store("alerts", notifyWickets ? "on" : "off");
        toast("Wicket alerts " + (notifyWickets ? "on" : "off"));
        alerts();
        break;
    }
  } catch (err) {
    toast(err.message);
  }
});
function alerts() {
  $("button.bell i").className = notifyWickets ? "bell-ring green" : "bell";
}
async function connect() {
  $("#connection").textContent = "Connecting";
  try {
    const [match] = await api("/api/matches");
    $(".badge").lastChild.textContent = match.ai
      ? "AI-assisted commentary"
      : "Live commentary";
    apiOffline = false;
    updateAuthAvailability(true);
    $("#connectionError").hidden = true;
    if (
      !latest() ||
      latest().seq > match.seq ||
      (match.seq === latest().seq && match.score.runs !== state().runs)
    ) {
      historyBalls = (await api("/balls?since=" + Math.max(0, match.seq - 350)))
        .balls;
      store("historyBalls", historyBalls);
      render();
    }
    const ws = (socket = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") +
        location.host +
        "/ws?matchId=demo&since=" +
        latest().seq,
    ));
    let ready = false;
    lastTime = Date.now();
    ws.onmessage = (e) => {
      lastTime = Date.now();
      const m = JSON.parse(e.data);
      if (m.type === "ball") {
        if (m.seq <= latest().seq) return;
        if (m.seq !== latest().seq + 1) return ws.close();
        historyBalls.push(m);
        historyBalls = historyBalls.slice(-350);
        if (ready) {
          render();
          store("historyBalls", historyBalls);
          if (
            m.wicket &&
            notifyWickets &&
            window.Notification?.permission === "granted"
          )
            navigator.serviceWorker?.ready.then((r) =>
              r.showNotification("Wicket! " + m.batter, {
                body: m.score.team + " " + m.score.runs + "/" + m.score.wickets,
              }),
            );
        }
      }
      if (m.type === "ready") {
        store("historyBalls", historyBalls);
        ready = true;
        $("#connection").textContent = "Live";
        messages = m.messages;
        board = m.rows;
        render();
        chat();
        loadMine();
      }
      if (m.type === "board") {
        if (session && m.userId === session.user.id) loadMine();
        board = m.rows;
        predict();
        if (dialog.open && $("#modal h2")?.textContent === "Leaderboard")
          rank();
      }
      if (m.type === "chat") {
        receiveChat(m);
      }
      if (m.type === "commentary") {
        const b = historyBalls.find((b) => b.seq === m.seq);
        if (b) {
          b.commentary = m.commentary;
          stats();
        }
      }
    };
    ws.onclose = retry;
  } catch (err) {
    apiOffline = true;
    updateAuthAvailability(false);
    $("#connectionError").hidden = false;
    $("#connectionError").textContent =
      err.message + (latest() ? " Showing the last saved score." : "");
    retry();
  }
}
function retry() {
  $("#connection").textContent = "Offline";
  if ($("#connectionError").hidden) {
    $("#connectionError").hidden = false;
    $("#connectionError").textContent =
      "Live connection interrupted. Reconnecting automatically.";
  }
  setTimeout(connect, 2000);
}
setInterval(() => {
  if (socket && Date.now() - lastTime > 60000)
  socket.close();
}, 4000);
if (location.protocol === "file:") {
  document.body.innerHTML =
    '<main class="wrap"><section class="empty"><h2>Start Krikbuzz Live</h2><p>Accounts and live scores need the local server. Double-click Start-Windows.cmd in the extracted folder, then open the address printed in the terminal.</p><a href="http://localhost:3000">Open default server</a></section></main>';
} else {
  alerts();
  render();
  chat();
  connect();
  navigator.serviceWorker?.register("/sw.js").catch(() => {});
}
