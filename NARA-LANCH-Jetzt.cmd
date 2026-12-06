@echo off
rem Rechnungen jetzt abholen und an Flamo schicken (Belege-Eingang): LANCH und danach Lieferando (Partner Hub).
rem /quiet = Aufgabe "Flamo LANCH" (woechentlich + Knopf in Flamo): schreibt Start/Ende-Marken in logs\lanch.log, der Knopf liest sie.
rem Lieferando laeuft nur, wenn es eingerichtet ist (NARA-Lieferando-Login.cmd hat das Profil angelegt).
setlocal
cd /d "%~dp0"
call scripts\lanch-env.cmd
if /i "%~1"=="/quiet" goto quiet
node lanch-bridge.mjs
if exist "%NARA_LIEFERANDO_PROFILE%" node lieferando-bridge.mjs
echo.
echo (Protokoll der automatischen Laeufe: logs\lanch.log)
pause
exit /b 0

:quiet
>> logs\lanch.log echo ### LANCH Start %date% %time%
node lanch-bridge.mjs >> logs\lanch.log 2>&1
set "RC=%errorlevel%"
if exist "%NARA_LIEFERANDO_PROFILE%" (
  node lieferando-bridge.mjs >> logs\lanch.log 2>&1
  if errorlevel 1 if "%RC%"=="0" set "RC=1"
)
>> logs\lanch.log echo ### LANCH Ende code=%RC%
exit /b %RC%
