@echo off
cd /d "%~dp0"
node --env-file=.env check-groq.js
pause
