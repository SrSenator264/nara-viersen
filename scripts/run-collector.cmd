@echo off
REM Startet den Abrechnungs-Sammler (LANCH usw.), wird woechentlich vom Aufgabenplaner aufgerufen.
REM Nutzt nur gespeicherte Sitzungen, loggt sich nie selbst ein. Konfiguration: platform-collector.config.json
cd /d "%~dp0.."
if not exist test-results mkdir test-results
if "%FLAMO_PW_CHANNEL%"=="" set FLAMO_PW_CHANNEL=msedge
node platform-statements-collector.mjs --config platform-collector.config.json >> test-results\collector.log 2>&1
