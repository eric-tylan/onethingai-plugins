# Finds Node.js on Windows for the OneThingAI plugin (Claude). Read-only: changes nothing.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File find-node.ps1
# Prints KEY=value lines: ON_PATH (node found on PATH), FOUND (best node.exe), VERSION, OK (Node 20+), CANDIDATE (every node.exe seen).
$ErrorActionPreference = 'SilentlyContinue'
$seen = New-Object System.Collections.Generic.List[string]
function Add-Candidate([string]$path) {
  if ($path -and (Test-Path -LiteralPath $path -PathType Leaf) -and -not $seen.Contains($path)) { $seen.Add($path) }
}
function Add-All([string]$pattern) {
  Get-ChildItem -Path $pattern -File | ForEach-Object { Add-Candidate $_.FullName }
}

$onPath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
if ($env:ONETHINGAI_NODE) { Add-Candidate $env:ONETHINGAI_NODE }
Add-Candidate $onPath
foreach ($line in (where.exe node 2>$null)) { if ($line -like '*.exe') { Add-Candidate $line } }
# PATH as stored for the machine and the user (an app started before a Node install misses these).
foreach ($scope in 'Machine', 'User') {
  foreach ($dir in ([Environment]::GetEnvironmentVariable('Path', $scope) -split ';')) { if ($dir) { Add-Candidate (Join-Path $dir 'node.exe') } }
}
Add-Candidate "$env:ProgramFiles\nodejs\node.exe"
Add-Candidate "${env:ProgramFiles(x86)}\nodejs\node.exe"
Add-Candidate "$env:LOCALAPPDATA\Programs\nodejs\node.exe"
if ($env:NVM_SYMLINK) { Add-Candidate "$env:NVM_SYMLINK\node.exe" }
Add-Candidate "$env:ProgramFiles\nvm\nodejs\node.exe"
if ($env:NVM_HOME) { Add-All "$env:NVM_HOME\v*\node.exe" }
Add-All "$env:APPDATA\nvm\v*\node.exe"
Add-Candidate "$env:LOCALAPPDATA\Volta\bin\node.exe"
Add-Candidate "$env:ProgramFiles\Volta\node.exe"
Add-All "$env:APPDATA\fnm\node-versions\*\installation\node.exe"
Add-All "$env:LOCALAPPDATA\fnm_multishells\*\node.exe"
Add-Candidate "$env:USERPROFILE\scoop\apps\nodejs-lts\current\node.exe"
Add-Candidate "$env:USERPROFILE\scoop\apps\nodejs\current\node.exe"
if ($env:ChocolateyInstall) { Add-Candidate "$env:ChocolateyInstall\bin\node.exe" }
Add-All "$env:USERPROFILE\.workbuddy\binaries\node\versions\*\node.exe"
Add-All "$env:USERPROFILE\.codebuddy\binaries\node\versions\*\node.exe"

$best = $null; $bestVersion = $null
foreach ($candidate in $seen) {
  $version = (& $candidate --version 2>$null | Select-Object -First 1)
  "CANDIDATE=$candidate $version"
  if (-not $best -and $version -match '^v(\d+)\.' -and [int]$Matches[1] -ge 20) { $best = $candidate; $bestVersion = $version }
}
"ON_PATH=$(if ($onPath) { $onPath } else { 'no' })"
# fnm gives each terminal a short-lived link (fnm_multishells\<id>\node.exe) that disappears when the terminal
# closes: report the real file behind it, so the path saved for ONETHINGAI_NODE keeps working.
if ($best -and $best -match 'fnm_multishells') {
  $real = (& $best -e "process.stdout.write(require('fs').realpathSync(process.execPath))" 2>$null)
  if ($real -and (Test-Path -LiteralPath $real)) { $best = $real }
}
if ($best) {
  "FOUND=$($best -replace '\\', '/')"
  "VERSION=$bestVersion"
  'OK=yes'
} else {
  'FOUND=none'
  'OK=no'
}
