@echo off
rem LANCH-Rechnungen jetzt abholen und an Flamo schicken (Belege-Eingang).
rem /quiet = Aufgabe "Flamo LANCH" (woechentlich + Knopf in Flamo): schreibt Start/Ende-Marken in logs\lanch.log, der Knopf liest sie.
setlocal
cd /d "%~dp0"
call scripts\lanch-env.cmd
if /i "%~1"=="/quiet" goto quiet
node lanch-bridge.mjs
echo.
echo (Protokoll der automatischen Laeufe: logs\lanch.log)
pause
exit /b 0

:quiet
>> logs\lanch.log echo ### LANCH Start %date% %time%
node lanch-bridge.mjs >> logs\lanch.log 2>&1
set "RC=%errorlevel%"
>> logs\lanch.log echo ### LANCH Ende code=%RC%
exit /b %RC%
