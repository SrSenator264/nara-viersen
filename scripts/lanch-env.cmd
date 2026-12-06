@echo off
rem Gemeinsame Einstellungen fuer die LANCH-Abholung (aus .env). Wird von NARA-LANCH-*.cmd mit "call" geladen.
rem Ladenrechner: schickt an http://127.0.0.1:PORT. Laptop: LANCH_SERVER_URL=https://kasse.flamo.co.de und NARA_SERVICE_KEY in .env.
set "PORT=4185"
set "NARA_BASE_URL="
if exist ".env" for /f "usebackq eol=# tokens=1,* delims==" %%a in (".env") do (
  if /i "%%a"=="PORT" set "PORT=%%b"
  if /i "%%a"=="NARA_SERVICE_KEY" set "NARA_SERVICE_KEY=%%b"
  if /i "%%a"=="LANCH_SERVER_URL" set "NARA_BASE_URL=%%b"
  if /i "%%a"=="NARA_LANCH_PROFILE" set "NARA_LANCH_PROFILE=%%b"
  if /i "%%a"=="NARA_LANCH_DATA" set "NARA_LANCH_DATA=%%b"
  if /i "%%a"=="LANCH_FROM_PERIOD" set "LANCH_FROM_PERIOD=%%b"
  if /i "%%a"=="FLAMO_PW_CHANNEL" set "FLAMO_PW_CHANNEL=%%b"
  if /i "%%a"=="NARA_LIEFERANDO_PROFILE" set "NARA_LIEFERANDO_PROFILE=%%b"
  if /i "%%a"=="NARA_LIEFERANDO_DATA" set "NARA_LIEFERANDO_DATA=%%b"
  if /i "%%a"=="LIEFERANDO_FROM_DATE" set "LIEFERANDO_FROM_DATE=%%b"
)
if "%NARA_LIEFERANDO_PROFILE%"=="" set "NARA_LIEFERANDO_PROFILE=D:\NARA-Playwright\lieferando-hub-profile"
if "%NARA_LIEFERANDO_DATA%"=="" set "NARA_LIEFERANDO_DATA=D:\NARA-Playwright\lieferando-data"
if "%NARA_BASE_URL%"=="" set "NARA_BASE_URL=http://127.0.0.1:%PORT%"
if "%FLAMO_PW_CHANNEL%"=="" set "FLAMO_PW_CHANNEL=msedge"
if not exist "logs" mkdir "logs"
