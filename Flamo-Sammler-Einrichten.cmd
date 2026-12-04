@echo off
REM LANCH-Rechnungen automatisch: einmal pro PC ausfuehren (Ladenrechner UND Laptop).
REM  1) Aufgabe "Flamo LANCH" im Aufgabenplaner: montags 09:00 (verpasst? -> laeuft beim naechsten Start nach)
REM  2) Desktop-Verknuepfung "LANCH Rechnungen holen" = jederzeit von Hand
REM  3) LANCH-Anmeldung (NARA-LANCH-Login.cmd)
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$a=New-ScheduledTaskAction -Execute '%~dp0NARA-LANCH-Jetzt.cmd' -Argument '/quiet' -WorkingDirectory '%~dp0'; $t=New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At 09:00; $s=New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30); try { Register-ScheduledTask -TaskName 'Flamo LANCH' -Action $a -Trigger $t -Settings $s -Force -ErrorAction Stop | Out-Null } catch { Write-Host $_.Exception.Message -ForegroundColor Red; exit 1 }; try { Unregister-ScheduledTask -TaskName 'Flamo Sammler' -Confirm:$false -ErrorAction Stop } catch {}; exit 0"
if errorlevel 1 (echo FEHLER: Aufgabe wurde NICHT angelegt.) else (echo OK: Aufgabe "Flamo LANCH" - montags 09:00.)
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut($d+'\LANCH Rechnungen holen.lnk'); $s.TargetPath='%~dp0NARA-LANCH-Jetzt.cmd'; $s.WorkingDirectory='%~dp0'; $s.IconLocation='%SystemRoot%\System32\shell32.dll,122'; $s.Save()"
echo OK: Desktop-Verknuepfung "LANCH Rechnungen holen".
echo.
call "%~dp0NARA-LANCH-Login.cmd"
