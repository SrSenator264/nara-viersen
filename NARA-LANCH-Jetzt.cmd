@echo off
rem LANCH-Rechnungen jetzt abholen und an Flamo schicken (Belege-Eingang). Woechentlich vom Aufgabenplaner mit /quiet.
setlocal
cd /d "%~dp0"
call scripts\lanch-env.cmd
if /i "%~1"=="/quiet" (
  node lanch-bridge.mjs >> logs\lanch.log 2>&1
  exit /b %errorlevel%
)
node lanch-bridge.mjs
echo.
echo (Protokoll der automatischen Laeufe: logs\lanch.log)
pause
