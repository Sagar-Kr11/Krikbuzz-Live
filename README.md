# Krikbuzz Live

Mobile-first India vs Australia T20 simulator. All scores are simulated. The public scoreboard requires no login. Use Node.js 24 with npm.

## Run locally

Extract the ZIP and open a terminal in the project folder. On Windows you can also double-click Start-Windows.cmd after installing Node 24.

```sh
npm ci
npm test
npm start
```

Open http://localhost:3000 in two tabs. Use Create account at the top of the page to post or predict. Enter a display name, email and a password of at least 6 characters (maximum 72 UTF-8 bytes). If the email is already registered, select Sign in and use the original password. No AI key is needed to register. Watch the other tab, close it and reopen it to test catch-up. Open Match Info for simulation rules. Use the bell for alerts on supported browsers. The process must stay open. On Windows PowerShell use npm.cmd if scripts are disabled.

## Updating an existing copy

Stop the previous process with Ctrl+C before updating. Back up the old folder. Extract this release into a new folder. To preserve local accounts, copy the original match.db and any matching match.db-wal and match.db-shm files together while the old server is stopped. Copy your private .env if used. If DATABASE_PATH points elsewhere, keep that setting. Never upload those files. Restart with Start-Windows.cmd and use the address it opens. If you were already registered, sign in again. No account data lives in the downloaded ZIP.

## If Create account does not work

- Open the address printed by the Node server. A static web server or an HTML file alone cannot create accounts.
- Check /api/health on that same address. It should return {"status":"ok"}. Keep the terminal open. If the page is stale, press Ctrl+F5.
- Browser storage is optional. With restricted storage, a new account still saves to the server but you may need to sign in again on reload.
- Run npm ci before npm test. The Windows launcher installs only runtime packages. Tests run against disposable databases, with simulated speech, notification and AI provider responses.

## Test logins and secrets

Windows startup creates a private .env on first launch with a generated JWT_SECRET. For manual setup run node setup-local.js before npm start. Generate JWT_SECRET using the following command and copy the result into the private environment only.

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

| Login | Password | Access |
|---|---|---|
| fan@example.test | Set FAN_PASSWORD before first start | Chat and predict |
| Set ADMIN_EMAIL before first start | Set ADMIN_PASSWORD | Fan rights and POST /api/matches/demo/simulate |

Set these before exposing the service. Existing accounts are never automatically promoted or reset. Without configured test credentials, register a fan through the UI. Without a local secret, restart invalidates tokens. Production requires a secret of at least 32 characters. Share real test passwords privately with evaluators only.

## AI configuration

The included template selects Groq. Set LLM_API_KEY in .env and run Check-Groq.cmd to check one request. Restart after editing. COMMENTARY_INTERVAL_SECONDS=1800 allows one background model request per half hour per running process. Other balls use local commentary. Chat and questions also consume quota. With adequate provider capacity, set the interval to 0 to request commentary for every ball. At interval 0 an always-on match can request about 33,230 commentary calls daily, plus chat and questions. Set provider spending and request limits before enabling. The provider sees delivery data, submitted chat text or questions and relevant score facts. Inform users before collecting messages. Without a key or after provider failure, commentary uses templates, chat uses a basic word filter and questions use matched intents. These fallbacks have limited language coverage. Verify provider responses and moderation with real credentials before grading.

## Deployment

Use a single always-on Node 24 service with WebSocket upgrades, HTTPS termination, no sleep, automatic restarts and a persistent writable volume. An included Dockerfile runs as the node user. Mount /data with write access for UID 1000. For non-Docker installs set DATABASE_PATH to the mounted database path, NODE_ENV to production and start with npm start after npm ci. Supply secrets through host settings. Route / and /ws to the same port. Use /api/health as a health check. Keep same-origin browser requests. Monitor disk usage and back up SQLite with a WAL-aware backup. Provision several GB for the first month and monitor growth.

Initialize a fresh public repository from these sources after reviewing git status. Exclude .env, the database and node_modules. Configure host secrets before the first deploy. Verify incognito access, signup, predictions, chat, Q&A, reconnection and 50-client latency on the public origin. Confirm availability through 31 January. No hosting or public repository is provisioned by the ZIP.

## Status

| Area | Implementation |
|---|---|
| M1 | bcrypt, expiring signed bearer tokens, database roles |
| M2–M3 | SQLite match log, 2.6-second simulator, live WebSocket and ordered replay |
| M4 | Unique pre-over picks, 10/3/0 settlement, live standings |
| M5 | Shared fan chat, sliding limit, filter and optional model classification |
| M6 | Constrained model selection for commentary and Q&A with verified fallback facts. External key required for model calls |
| M7 | Responsive layout, tabs, native controls, live regions, empty states |
| Extras | Cached scorecard after online use, browser speech input where supported, wicket notifications while connected |
| Outstanding | Public deployment, provider verification, remote tests. Redis, innings summaries and closed-browser push are absent |

## AI usage log

Codex read the supplied brief, reviewed a public cricket score listing, implemented the client, server, game engine and tests, inspected the desktop layout and prepared these deployment notes. Image generation created the stadium background. Inter, flag-icons and Lucide licenses are in licenses/. Review the implementation and run the tests before the solo walkthrough.

## Three-line submission draft

Krikbuzz Live streams a simulated T20 match with ball-by-ball scores, predictions, fan chat and match questions.  
Node.js, SQLite and WebSockets preserve delivery order through reconnects, with optional model-assisted commentary and moderation.  
Next I would separate fan-out and scoring with Redis and add three-highlight innings summaries.
