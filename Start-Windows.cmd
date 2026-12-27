@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 24 first. & pause & exit /b 1)
node -e "if(Number(process.versions.node.split('.')[0]) < 24)process.exit(1)" || (echo Please install Node.js 24 or later. & pause & exit /b 1)
node -e "for(const m of ['express','ws','bcryptjs','jsonwebtoken'])require.resolve(m)" >nul 2>nul
if errorlevel 1 call npm.cmd ci --omit=dev --no-audit --no-fund
if errorlevel 1 (echo Setup failed. Check your network and retry. & pause & exit /b 1)
node setup-local.js || (pause & exit /b 1)
set KRIKBUZZ_OPEN=1
node --env-file-if-exists=.env server.js
if errorlevel 1 echo If the port is busy, close any earlier Krikbuzz server and try again.
pause
