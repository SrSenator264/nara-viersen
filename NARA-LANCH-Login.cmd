@echo off
rem LANCH einmal pro PC einrichten: 1) optional Zugangsdaten verschluesselt speichern (Auto-Login)  2) Fenster: selbst anmelden, dann schliessen.
setlocal
cd /d "%~dp0"
call scripts\lanch-env.cmd
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0lanch-login-save.ps1"
echo.
echo Jetzt oeffnet sich LANCH. Anmelden, pruefen dass die Rechnungen sichtbar sind, dann das Fenster schliessen.
node lanch-bridge.mjs --login
echo.
echo Probelauf (sendet nichts):
node lanch-bridge.mjs --dry-run
pause
