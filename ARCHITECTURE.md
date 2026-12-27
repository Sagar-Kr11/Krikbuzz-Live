# Architecture and walkthrough

```mermaid
flowchart TD
  UI[Browser] -->|REST| API[Express]
  API --> DB[(SQLite WAL)]
  Timer[2.6 s clock] --> Game[Delivery and scoring]
  API -->|Admin| Game
  Game -->|Atomic commit| DB
  Game -->|After commit| Hub[WebSocket hub]
  DB -->|Replay| Hub
  Hub --> UI
  Game -->|Deferred| AI[Model adapter]
  API -->|Moderation and questions| AI
  AI -->|Commentary update| Hub
```

## Persistent data

- users holds a unique email, display name, bcrypt hash and role. A seven-day JWT carries only the user ID and time claims. Protected endpoints load roles from storage.
- matches identifies the one supported stream, demo. The initial 198 simulated events create a mid-match view. The simulator resumes the latest stored snapshot after restart.
- balls uses the primary key (matchId, seq). JSON holds the delivery and cumulative innings snapshot, including both batters, bowling figures, extras, partnership and current over. Storage grows linearly with time. Snapshots avoid rescanning history for every question.
- predictions uses (userId, matchId, innings, over) as its key. Over numbers run from 1 through 20. Innings numbers increase across loops so earlier picks never collide. The first delivery locks the over, even if illegal. A completed or innings-ending over settles against runs including extras. Unplayed future overs do not count. The leaderboard sums awarded points across loops.
- chat stores user ID, match, text and server time. After moderation, counting recent rows and inserting execute synchronously on the same process. The latest 50 messages load on connect.

## Walkthrough questions

**Why is replay gap-free?** A reconnect supplies the last received sequence. A replaying socket stays outside live fan-out. It reads ascending batches of 64 rows, advancing its cursor after each queued frame. New commits while replay yields become part of the next batch. Checking the latest sequence and joining the live set happen in one synchronous event loop turn. WebSocket preserves frame order. The client ignores duplicates and reconnects on gaps. The browser retains a rolling 350-event window. REST history remains available from sequence zero.

**What makes the score correct?** game.js counts only legal balls for overs and rates. It handles wides, no-balls, free hits, strike rotation, ten wickets and chases. The displayed overs use quotient and remainder, while run rate divides runs by legal balls and multiplies by six. The simulator models a subset of cricket outcomes. It omits run-outs, byes, leg byes, DLS and super overs.

**How is AI grounded?** A deterministic line ships with the ball. Only after persistence and broadcast can a model select a different supported phrase. A 2.4-second timeout and an integer-only response parser constrain output. Q&A uses facts from the last committed innings and a refusal option. No model text enters score fields. Interpretation can still select an irrelevant fact. Messages are untrusted data, never system instructions. Provider failures fall back to local rules.

**What fails at 100,000 fans?** One process handles sockets, hashing, SQL and serialization. File descriptors, outbound bandwidth, slow sockets and synchronous database activity limit capacity. Move to a single elected sequencer per match, partitioned durable event storage, Redis Pub/Sub across stateless WebSocket nodes and a shared rate limiter. Subscribe before replay, buffer new events and drain by sequence after the replay watermark. Recover dropped Pub/Sub events from durable storage. Move model work to bounded queues, cache standings and use compact event deltas plus periodic snapshots.

## Validation

npm test starts an isolated in-memory server with random test credentials, runs API and socket checks and shuts it down. The latency clock spans the server delivery timestamp through client JSON receipt on the same machine. This measures local behavior only. Verify production with synchronized clocks and multiple networks. Rate-limit auth and public AI requests at the reverse proxy, monitor provider quotas and protect access to the database volume.
