# Speichert die LANCH-Zugangsdaten (partner.lanch.com) verschluesselt (Windows DPAPI: nur dieser Windows-Benutzer auf diesem PC kann sie lesen).
# Die LANCH-Abholung meldet sich damit selbst wieder an, wenn LANCH abmeldet. Nichts davon geht ins GitHub oder an Flamo.
$dir = if ($env:NARA_LANCH_DATA) { $env:NARA_LANCH_DATA } else { 'D:\NARA-Playwright\lanch-data' }
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Write-Host ''
Write-Host 'LANCH Auto-Login einrichten (optional)' -ForegroundColor Cyan
Write-Host 'E-Mail und Passwort wie beim normalen Login auf partner.lanch.com. Leer lassen = ueberspringen.'
$user = Read-Host 'E-Mail'
if (-not $user) { Write-Host 'Uebersprungen - kein Auto-Login (bei Abmeldung kommt ein Telegram-Hinweis).' -ForegroundColor Yellow; exit 0 }
$pass = Read-Host 'Passwort' -AsSecureString
if ($pass.Length -eq 0) { Write-Host 'Abgebrochen - nichts gespeichert.' -ForegroundColor Yellow; exit 0 }
@{ user = $user; pass = ($pass | ConvertFrom-SecureString) } | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $dir 'login.dat')
Write-Host 'Gespeichert (verschluesselt).' -ForegroundColor Green
Write-Host 'Loeschen: einfach diese Datei entfernen ->' (Join-Path $dir 'login.dat')
