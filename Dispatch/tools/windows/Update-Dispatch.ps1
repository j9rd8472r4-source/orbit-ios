<#
.SYNOPSIS
  Keeps Dispatch up to date on this PC from the public GitHub releases.

.DESCRIPTION
  - Downloads every Dispatch iPhone build (Dispatch-<version>.ipa) into <Root>\Builds\iPhone, never re-downloading one it has.
  - Downloads the newest Windows build for this PC's processor (ARM64 or x64) into <Root>\Builds\Windows, verifies its
    SHA-256 against the release's SHA256SUMS.txt, and installs it side by side as <Root>\App\<version>\Dispatch.exe.
  - Points the "Dispatch" desktop shortcut at the newest version (or at -Version, which is how you roll back).
  - Appends what it did to <Root>\history.csv.
  Mail data and sign-ins are not in these folders (they live in the app's own profile and Windows Credential Manager),
  so switching versions keeps them.

.EXAMPLE
  .\Update-Dispatch.ps1                       # update now
  .\Update-Dispatch.ps1 -Version 0.1.0        # roll back (or forward) to an installed or published version
  .\Update-Dispatch.ps1 -InstallSchedule      # also check every 30 minutes and at sign-in
  .\Update-Dispatch.ps1 -RemoveSchedule
#>
[CmdletBinding()]
param(
  [string]$Root = 'C:\Projects\SoftwareProjects\Dispatch',
  [string]$Version,
  [string]$Repo = 'j9rd8472r4-source/orbit-ios',
  [switch]$InstallSchedule,
  [switch]$RemoveSchedule,
  [switch]$Quiet
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$TaskName = 'Dispatch Updater'

function Say($m) { if (-not $Quiet) { Write-Host $m } }
function Log($action, $ver, $detail) {
  $f = Join-Path $Root 'history.csv'
  if (-not (Test-Path $f)) { 'time,action,version,detail' | Set-Content -Encoding UTF8 $f }
  ('{0},{1},{2},"{3}"' -f (Get-Date -Format s), $action, $ver, ($detail -replace '"', "'")) | Add-Content -Encoding UTF8 $f
}

if ($RemoveSchedule) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue; Say "Removed '$TaskName'."; return }

if ($InstallSchedule) {
  $self = Join-Path $Root 'Update-Dispatch.ps1'
  New-Item -ItemType Directory -Force $Root | Out-Null
  if ($PSCommandPath -ne $self) { Copy-Item -Force $PSCommandPath $self }
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$self`" -Root `"$Root`" -Quiet"
  $triggers = @(
    (New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"),
    (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 30))
  )
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 20)
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Settings $settings -Description 'Downloads new Dispatch builds (iPhone IPAs and Windows) from GitHub and updates the desktop shortcut.' -Force | Out-Null
  Say "Scheduled '$TaskName' (every 30 minutes and at sign-in)."
}

$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }
$ipaDir = Join-Path $Root 'Builds\iPhone'
$winDir = Join-Path $Root 'Builds\Windows'
$appDir = Join-Path $Root 'App'
New-Item -ItemType Directory -Force $ipaDir, $winDir, $appDir | Out-Null

# --- releases (public repo: no token needed) ---
$headers = @{ 'User-Agent' = 'Dispatch-Updater'; 'Accept' = 'application/vnd.github+json' }
$releases = @()
try {
  # Windows PowerShell 5.1 passes a JSON array down the pipeline as one object: unroll it first.
  $all = Invoke-RestMethod -Headers $headers -Uri "https://api.github.com/repos/$Repo/releases?per_page=100"
  $releases = @($all | ForEach-Object { $_ }) | Where-Object { $_.tag_name -like 'dispatch-v*' -and -not $_.draft }
} catch { Say "Couldn't reach GitHub: $($_.Exception.Message)"; if (-not $Version) { return } }

function VerOf($tag) { [version]($tag -replace '^dispatch-v', '') }
$releases = @($releases | Sort-Object { VerOf $_.tag_name } -Descending)

function Get-Asset($rel, $name, $dest) {
  $a = $rel.assets | Where-Object { $_.name -eq $name } | Select-Object -First 1
  if (-not $a) { return $false }
  $tmp = "$dest.part"
  Invoke-WebRequest -Headers $headers -Uri $a.browser_download_url -OutFile $tmp -UseBasicParsing
  $sums = $rel.assets | Where-Object { $_.name -eq 'SHA256SUMS.txt' } | Select-Object -First 1
  if ($sums) {
    $text = (Invoke-WebRequest -Headers $headers -Uri $sums.browser_download_url -UseBasicParsing).Content
    if ($text -is [byte[]]) { $text = [Text.Encoding]::UTF8.GetString($text) }
    $line = ($text -split "`n") | Where-Object { $_ -match ([regex]::Escape($name) + '\s*$') } | Select-Object -First 1
    if ($line) {
      $want = ($line -split '\s+')[0].ToLower()
      $got = (Get-FileHash -Algorithm SHA256 $tmp).Hash.ToLower()
      if ($want -ne $got) { Remove-Item $tmp -Force; throw "Checksum mismatch for $name" }
    }
  }
  Move-Item -Force $tmp $dest
  return $true
}

# --- every iPhone build, one file per version ---
foreach ($r in $releases) {
  $v = VerOf $r.tag_name
  $ipa = $r.assets | Where-Object { $_.name -like '*.ipa' } | Select-Object -First 1
  if (-not $ipa) { continue }
  $dest = Join-Path $ipaDir "Dispatch-$v.ipa"
  $stamp = "$dest.updated"
  $published = [datetime]$ipa.updated_at
  if ((Test-Path $dest) -and (Test-Path $stamp) -and ((Get-Content $stamp) -eq $published.ToString('o'))) { continue }
  if (Get-Asset $r $ipa.name $dest) { $published.ToString('o') | Set-Content $stamp; Say "iPhone build saved: $dest"; Log 'ipa' $v $dest }
}

# --- Windows: newest (or the requested version) ---
$target = if ($Version) { $releases | Where-Object { (VerOf $_.tag_name) -eq [version]$Version } | Select-Object -First 1 } else { $releases | Select-Object -First 1 }
$want = if ($Version) { [version]$Version } elseif ($target) { VerOf $target.tag_name } else { $null }
if (-not $want) { Say 'No Dispatch release found yet.'; return }

$exe = Join-Path $appDir "$want\Dispatch.exe"
$portableName = "Dispatch-$want-windows-$arch-portable.exe"
$setupName = "Dispatch-$want-windows-$arch-setup.exe"
$assetStamp = Join-Path $appDir "$want\.release"
$current = if ($target) { ($target.assets | Where-Object { $_.name -eq $portableName } | Select-Object -First 1).updated_at } else { $null }
$needs = -not (Test-Path $exe) -or ($current -and (-not (Test-Path $assetStamp) -or (Get-Content $assetStamp) -ne ([datetime]$current).ToString('o')))
if ($needs) {
  if (-not $target) { throw "Version $want is neither installed nor published." }
  $portable = Join-Path $winDir $portableName
  if (-not (Get-Asset $target $portableName $portable)) { throw "Release $($target.tag_name) has no $portableName" }
  [void](Get-Asset $target $setupName (Join-Path $winDir $setupName))
  New-Item -ItemType Directory -Force (Split-Path $exe) | Out-Null
  # Only a rebuild of the same version overwrites a file that may be running; a new version goes in its own folder.
  $running = Get-Process -Name 'Dispatch' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }
  if ($running) { $running | Stop-Process -Force; Start-Sleep -Milliseconds 800 }
  Copy-Item -Force $portable $exe
  ([datetime]$current).ToString('o') | Set-Content $assetStamp
  Say "Installed Dispatch $want ($arch): $exe"
  Log 'install' $want $exe
}

# --- desktop shortcut always points at the chosen version ---
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = Join-Path $desktop 'Dispatch.lnk'
$shell = New-Object -ComObject WScript.Shell
$old = if (Test-Path $lnk) { $shell.CreateShortcut($lnk).TargetPath } else { '' }
if ($old -ne $exe) {
  if (Test-Path $lnk) { Remove-Item -Force $lnk }
  $s = $shell.CreateShortcut($lnk)
  $s.TargetPath = $exe
  $s.WorkingDirectory = Split-Path $exe
  $s.IconLocation = "$exe,0"
  $s.Description = "Dispatch $want"
  $s.Save()
  Say "Desktop shortcut now opens Dispatch $want."
  Log 'shortcut' $want $lnk
}
"$want" | Set-Content (Join-Path $Root 'current-version.txt')
