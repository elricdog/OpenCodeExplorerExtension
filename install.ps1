# OpenCode Explorer — one-command installer (Windows / SMIOpenCode).
# Run from GitHub:  irm https://raw.githubusercontent.com/elricdog/OpenCodeExplorerExtension/main/install.ps1 | iex
# It clones the repo, installs deps, and registers the plugin in the app config. Idempotent.

$ErrorActionPreference = "Stop"
$Repo = "https://github.com/elricdog/OpenCodeExplorerExtension.git"
$Target = Join-Path $env:LOCALAPPDATA "OpenCodeExplorer"

function Write-Step($msg) { Write-Host "  $msg" -ForegroundColor Cyan }
function Write-Ok($msg) { Write-Host "  $msg" -ForegroundColor Green }
function Write-Warn($msg) { Write-Host "  $msg" -ForegroundColor Yellow }

# 1. Get the code (clone or update).
if (-not (Test-Path (Join-Path $Target ".git"))) {
  Write-Step "Downloading OpenCode Explorer to $Target ..."
  if (Get-Command git -ErrorAction SilentlyContinue) {
    git clone --depth 1 $Repo $Target | Out-Null
  } else {
    $zip = "https://codeload.github.com/elricdog/OpenCodeExplorerExtension/zip/refs/heads/main"
    $tmp = Join-Path $env:TEMP "oce.zip"
    Invoke-WebRequest -Uri $zip -OutFile $tmp -UseBasicParsing
    Expand-Archive -Path $tmp -DestinationPath $env:TEMP -Force
    Move-Item (Join-Path $env:TEMP "OpenCodeExplorerExtension-main") $Target -Force
    Remove-Item $tmp
  }
} else {
  Write-Step "Updating existing install ..."
  git -C $Target pull | Out-Null
}

# 2. Install server dependencies (GUI bundle is prebuilt).
if (Get-Command npm -ErrorAction SilentlyContinue) {
  Write-Step "Installing dependencies (npm) ..."
  Push-Location $Target
  npm install --omit=dev --no-audit --no-fund | Out-Null
  Pop-Location
} else {
  Write-Warn "npm not found: the GUI works, but the server may need Node.js >= 20."
}

# 3. Register in the app config (idempotent).
# Prefer the official OpenCode config; then any rebrand config dir under
# %APPDATA%\<app-id>\config (e.g. com.smi2000.smio-pencode); then create the
# official one if nothing exists.
$candidates = @()
$rebrands = Get-ChildItem $env:APPDATA -Directory -ErrorAction SilentlyContinue |
  Where-Object { Test-Path (Join-Path $_.FullName "config\opencode.jsonc") -or (Test-Path (Join-Path $_.FullName "config\opencode.json")) }
foreach ($app in $rebrands) {
  $c = Join-Path $app.FullName "config\opencode.jsonc"
  if (-not (Test-Path $c)) { $c = Join-Path $app.FullName "config\opencode.json" }
  $candidates += $c
}
$candidates += (Join-Path $HOME ".config\opencode\opencode.jsonc")
$candidates += (Join-Path $HOME ".config\opencode\opencode.json")
$config = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $config) { $config = Join-Path $HOME ".config\opencode\opencode.jsonc"; New-Item -ItemType Directory -Force (Split-Path $config) | Out-Null }

$pkg = ($Target -replace "\\", "/")
$raw = if (Test-Path $config) { Get-Content $config -Raw } else { $null }
if (-not $raw -or $raw.Trim() -eq "") { $raw = "{}" }
if ($raw -match [regex]::Escape($pkg)) {
  Write-Ok "Already registered in $config"
} else {
  $entry = "{ `"package`": `"$pkg`", `"options`": {} }"
  if ($raw -match '"plugins"\s*:\s*\[') {
    $raw = $raw -replace '("plugins"\s*:\s*\[)', "`$1 $entry,"
  } elseif ($raw.Trim() -eq "{}") {
    $raw = "{ `"plugins`": [ $entry ] }"
  } else {
    $raw = $raw -replace '(\{)', "`$1 `"plugins`": [ $entry ],"
  }
  [System.IO.File]::WriteAllText($config, $raw, (New-Object System.Text.UTF8Encoding $false))
  Write-Ok "Registered in $config"
}

Write-Host ""
Write-Ok "OpenCode Explorer installed. Restart the app (or reload plugins) and press Ctrl+Shift+E."