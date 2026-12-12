# Erzeugt EINMALIG den Signatur-Schluessel der Flamo Fahrer-App. Nur der Inhaber fuehrt das aus.
# Schluessel und Passwort liegen in Dokumente\Flamo-App-Schluessel (bei OneDrive-Dokumenten also auch im eigenen OneDrive) und kommen nie in Git oder in einen Chat.
# Ohne diesen Schluessel kann die App nie wieder aktualisiert werden: Ordner bitte zusaetzlich auf einen USB-Stick kopieren.
param([string]$Dir = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Flamo-App-Schluessel'), [switch]$NoOpen)
$ErrorActionPreference = 'Stop'
$file = Join-Path $Dir 'ANDROID_SIGNING.txt'
if (-not (Test-Path $file)) {
  $keytool = if ($env:JAVA_HOME -and (Test-Path "$env:JAVA_HOME\bin\keytool.exe")) { "$env:JAVA_HOME\bin\keytool.exe" } else { (Get-Command keytool).Source }
  New-Item -ItemType Directory -Force $Dir | Out-Null
  $p12 = Join-Path $Dir 'flamo-fahrer.p12'
  if (Test-Path $p12) { throw "Es gibt schon einen Schluessel in $Dir, aber ANDROID_SIGNING.txt fehlt. Nichts geaendert." }
  $bytes = New-Object byte[] 24
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $env:FLAMO_KEYPASS = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  try {
    $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    & $keytool -genkeypair -keystore $p12 -storetype PKCS12 -alias flamo -keyalg RSA -keysize 3072 -validity 18250 -dname 'CN=Flamo Fahrer' '-storepass:env' FLAMO_KEYPASS '-keypass:env' FLAMO_KEYPASS 2>$null
    $ErrorActionPreference = $old
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $p12)) { throw 'keytool konnte den Schluessel nicht erzeugen.' }
    $json = '{"keystore":"' + [Convert]::ToBase64String([IO.File]::ReadAllBytes($p12)) + '","password":"' + $env:FLAMO_KEYPASS + '"}'
    [IO.File]::WriteAllText($file, $json)
  } finally { Remove-Item Env:FLAMO_KEYPASS -ErrorAction SilentlyContinue }
}
if (-not $NoOpen) {
  Set-Clipboard -Value ([IO.File]::ReadAllText($file))
  Start-Process 'https://github.com/SrSenator264/nara-viersen/settings/secrets/actions/new'
  Write-Host 'Fertig. Der geheime Text ist in der Zwischenablage.'
  Write-Host 'GitHub:  Name = ANDROID_SIGNING   |   Secret = Strg+V   |   Add secret'
}
Write-Host "Sicherung: $Dir  (bitte auf einen USB-Stick kopieren)"