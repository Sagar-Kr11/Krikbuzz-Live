# Krikbuzz-Live
Krikbuzz Live is a real-time, mobile-first live cricket match centre built to keep fans synced to the action without missing a ball. Powered by a WebSocket hub and a continuous ball simulator (demo match), it delivers sequenced ball-by-ball updates in under a second and automatically replays missed deliveries when a client reconnects.

Core Features:

Live Feed & Scoreboard: Real-time runs, wickets, legal-ball overs, and run rate backed by persistent, sequenced delivery logs.

Predictions & Leaderboard: Over-by-over run bucket predictions (0-5, 6-10, 11+) with automatic locking, scoring, and a live leaderboard.

Moderated Fan Chat: Real-time match chat with rate limiting (5 messages / 10s) and AI-powered abuse moderation.

Grounded AI Features: Non-blocking, one-line ball-by-ball AI commentary and an "Ask the Match" Q&A assistant that answers strictly from stored match data.

Auth & Roles: Server-enforced fan and admin roles using Bearer token authentication.
