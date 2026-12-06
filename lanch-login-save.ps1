# Speichert Portal-Zugangsdaten verschluesselt (Windows DPAPI: nur dieser Windows-Benutzer auf diesem PC kann sie lesen).
# Die Abholung meldet sich damit selbst wieder an, wenn das Portal abmeldet. Nichts davon geht ins GitHub oder an Flamo.
#   LANCH (Standard):  lanch-login-save.ps1
#   Lieferando:        lanch-login-save.ps1 -Name Lieferando -Portal partner-hub.lieferando.de -Dir D:\NARA-Playwright\lieferando-data
param(
  [string]$Name = 'LANCH',
  [string]$Portal = 'partner.lanch.com',
  [string]$Dir = ''
)
$dir = if ($Dir) { $Dir } elseif ($Name -eq 'LANCH' -and $env:NARA_LANCH_DATA) { $env:NARA_LANCH_DATA } elseif ($Name -ne 'LANCH' -and $env:NARA_LIEFERANDO_DATA) { $env:NARA_LIEFERANDO_DATA } else { 'D:\NARA-Playwright\lanch-data' }
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Write-Host ''
Write-Host "$Name Auto-Login einrichten (optional)" -ForegroundColor Cyan
Write-Host "E-Mail/Benutzername und Passwort wie beim normalen Login auf $Portal. Leer lassen = ueberspringen."
$user = Read-Host 'E-Mail / Benutzername'
if (-not $user) { Write-Host 'Uebersprungen - kein Auto-Login (bei Abmeldung kommt ein Telegram-Hinweis).' -ForegroundColor Yellow; exit 0 }
$pass = Read-Host 'Passwort' -AsSecureString
if ($pass.Length -eq 0) { Write-Host 'Abgebrochen - nichts gespeichert.' -ForegroundColor Yellow; exit 0 }
@{ user = $user; pass = ($pass | ConvertFrom-SecureString) } | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $dir 'login.dat')
Write-Host 'Gespeichert (verschluesselt).' -ForegroundColor Green
Write-Host 'Loeschen: einfach diese Datei entfernen ->' (Join-Path $dir 'login.dat')
