@echo off
REM Plant den Abrechnungs-Sammler (LANCH usw.) woechentlich im Windows-Aufgabenplaner: montags 09:00. Einmal ausfuehren.
REM Vorher: platform-collector.config.json anlegen (Vorlage: platform-collector.config.example.json) und die Sitzung einmal speichern.
if not exist "%~dp0platform-collector.config.json" (
  echo FEHLER: platform-collector.config.json fehlt. Vorlage kopieren: platform-collector.config.example.json
  pause
  exit /b 1
)
schtasks /create /tn "Flamo Sammler" /tr "\"%~dp0scripts\run-collector.cmd\"" /sc weekly /d MON /st 09:00 /f
if errorlevel 1 (
  echo FEHLER: Aufgabe wurde NICHT angelegt.
) else (
  echo Fertig. Test jetzt mit: schtasks /run /tn "Flamo Sammler"   ^(Protokoll: test-results\collector.log^)
)
pause
