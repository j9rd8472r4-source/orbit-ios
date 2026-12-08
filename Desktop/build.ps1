# Builds the app into a standalone folder and adds Desktop + Start-menu shortcuts.
# Name, icon and description come from app.config.js — nothing app-specific is hard-coded here.
# Usage (from this folder):  powershell -ExecutionPolicy Bypass -File build.ps1 [-Dest <folder>]
param([string]$Dest)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
# The desktop app is the subfolder with the iPhone link (main\phone-server.js). The root main.js, main\ and renderer\ are an
# older copy without it: packaging those (as this script did until 2026-11-23) installed an app with no iPhone link.
$src = (Get-ChildItem $PSScriptRoot -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'main\phone-server.js') } | Select-Object -First 1).FullName
if (-not $src) { throw 'The desktop app folder (the one with main\phone-server.js) was not found next to build.ps1.' }

# 1. Electron (npm)
if (-not (Test-Path node_modules\electron\dist\electron.exe)) {
  npm install
  node node_modules\electron\install.js   # newer npm can skip Electron's download script
}

# 2. Settings from app.config.js (validated by main/config.js)
Push-Location $src
$cfg = node -e "const {config}=require('./main/config');console.log(JSON.stringify({id:config.id,name:config.brand.name,description:config.brand.description,icon:config.brand.icon,mark:config.brand.mark,previous:config.brand.previousNames||[]}))" | ConvertFrom-Json
Pop-Location
if (-not $cfg) { throw 'app.config.js could not be read; run "npm test" to see what is wrong with it.' }
$name = $cfg.name
if (-not $Dest) { $Dest = "$env:LOCALAPPDATA\Programs\$name" }

# 3. Python: record the exact executable so the app never depends on PATH at launch
$py = (python -c "import sys; print(sys.executable)")
if ($LASTEXITCODE -ne 0 -or -not $py -or $py -match 'WindowsApps') { throw 'Python not found. Install Python 3.11+ from python.org (tick "Add to PATH"), then re-run.' }

# 4. Music engine (yt-dlp, ytmusicapi) into a private staging folder, copied beside the exe below.
#    Kept out of Python's per-user site-packages so the app works however it is launched.
$stage = Join-Path $env:TEMP "$($cfg.id)-engine-build"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
& $py -m pip install --disable-pip-version-check --upgrade --target "$stage\pylib" "yt-dlp[default]" ytmusicapi
if ($LASTEXITCODE -ne 0) { throw 'Installing the music engine (yt-dlp, ytmusicapi) failed; see the pip output above.' }
Set-Content -Encoding ascii "$stage\python.txt" $py

# 5. Package: Electron runtime + app sources in resources\app (Electron's documented manual packaging)
# An app that was renamed may still be running under its old name: stop it first (the new app moves its data on first start).
foreach ($old in $cfg.previous) { Get-Process $old -ErrorAction SilentlyContinue | Stop-Process -Force }
Get-Process $name -ErrorAction SilentlyContinue | Stop-Process -Force
for ($i = 0; $i -lt 20 -and (Get-Process $name -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 250 }
Start-Sleep -Milliseconds 500   # let Windows release the exe's file lock
if (Test-Path $Dest) {
  # Windows (or an antivirus scan) can keep the exe locked for a moment after it exits: retry before giving up.
  for ($try = 1; $try -le 12; $try++) {
    try { Remove-Item -Recurse -Force $Dest -ErrorAction Stop; break }
    catch { if ($try -eq 12) { throw "Could not remove the old install at $Dest (is $name still open?): $($_.Exception.Message)" }; Get-Process $name -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep -Seconds 1 }
  }
}
Copy-Item -Recurse node_modules\electron\dist $Dest
Rename-Item "$Dest\electron.exe" "$name.exe"
Remove-Item "$Dest\resources\default_app.asar" -ErrorAction SilentlyContinue
$app = New-Item -ItemType Directory -Force "$Dest\resources\app"
foreach ($f in 'package.json', 'main.js', 'preload.js', 'app.config.js') { Copy-Item (Join-Path $src $f) $app }
# phone\ is the iPhone app's screens, which the phone link (main\phone-server.js) serves for the iPhone preview
# desktop\ and web\ are Orbit desktop 4.0: the window's bridge and player, and the iPhone app's screens (a copy of the repo's Web/)
foreach ($d in 'core', 'main', 'renderer', 'worker', 'phone', 'desktop', 'web') { Copy-Item -Recurse (Join-Path $src $d) "$app\$d" }
# Only the icon files the app uses (named in app.config.js), not the design-exploration material in assets\
foreach ($f in @($cfg.icon, $cfg.mark)) {
  $target = Join-Path $app $f
  New-Item -ItemType Directory -Force (Split-Path $target) | Out-Null
  Copy-Item (Join-Path $src $f) $target -Force
}
Copy-Item -Recurse $stage "$Dest\engine"
Remove-Item -Recurse -Force $stage
Copy-Item THIRD_PARTY_NOTICES.md $Dest -ErrorAction SilentlyContinue

# 6. Shortcuts
$ver = (Push-Location $src; node -e "console.log(require('./app.config.js').desktopVersion || 'app')"; Pop-Location)
$icoCopy = Join-Path $Dest "$name-$ver.ico"
Copy-Item (Join-Path $app $cfg.icon) $icoCopy -Force
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
  $lnk = $shell.CreateShortcut("$folder\$name.lnk")
  $lnk.TargetPath = "$Dest\$name.exe"
  $lnk.WorkingDirectory = $Dest
  # A file name per version: Windows caches shortcut icons by path, so a new icon under the old path keeps showing the old one
  $lnk.IconLocation = $icoCopy
  $lnk.Description = $cfg.description
  $lnk.Save()
}
# 7. After a rename: remove the old install and its shortcuts so there is only one app (the old data folder was moved by the new app)
foreach ($old in $cfg.previous) {
  foreach ($folder in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) { Remove-Item "$folder\$old.lnk" -ErrorAction SilentlyContinue }
  $oldDir = "$env:LOCALAPPDATA\Programs\$old"
  if ($oldDir -ne $Dest -and (Test-Path $oldDir)) {
    for ($try = 1; $try -le 8; $try++) {
      try { Remove-Item -Recurse -Force $oldDir -ErrorAction Stop; Write-Host "Removed the old $old install."; break }
      catch { if ($try -eq 8) { Write-Warning "Could not remove $oldDir ($($_.Exception.Message)); delete it by hand." } else { Start-Sleep -Seconds 1 } }
    }
  }
}
Write-Host "Built $Dest\$name.exe and added Desktop + Start menu shortcuts."
