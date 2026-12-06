@echo off
rem Lieferando Partner Hub einmal pro PC einrichten: 1) Zugangsdaten verschluesselt speichern (Auto-Login)  2) Fenster: selbst anmelden, dann schliessen.
setlocal
cd /d "%~dp0"
call scripts\lanch-env.cmd
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0lanch-login-save.ps1" -Name Lieferando -Portal partner-hub.lieferando.de -Dir "%NARA_LIEFERANDO_DATA%"
echo.
echo Jetzt oeffnet sich der Lieferando Partner Hub. Anmelden, warten bis die Rechnungen sichtbar sind (bis 40 Sekunden), dann das Fenster schliessen.
node lieferando-bridge.mjs --login
echo.
echo Probelauf (sendet nichts):
node lieferando-bridge.mjs --dry-run
pause
