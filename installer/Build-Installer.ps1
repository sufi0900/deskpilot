<#
.SYNOPSIS
    Builds DeskPilot's Python engine sidecar + Electron UI + Windows NSIS installer (.exe).
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$venv = Join-Path $root '.build-venv'
$py = Join-Path $venv 'Scripts\python.exe'
if (-not (Test-Path $py)) {
    & py -3.12 -m venv $venv
    if ($LASTEXITCODE -ne 0) { throw 'Python 3.12 is required.' }
}

Write-Host '1/4 Installing Python engine & PyInstaller dependencies...'
& $py -m pip install --upgrade pip | Out-Null
& $py -m pip install -r requirements.txt pyinstaller
if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed.' }

Write-Host '2/4 Generating DeskPilot icon & bundling Python sidecar...'
& $py installer\make_icon.py
if ($LASTEXITCODE -ne 0) { throw 'Icon generation failed.' }
& $py -m PyInstaller --noconfirm --clean --distpath backend-dist installer\deskpilot-backend.spec
if ($LASTEXITCODE -ne 0) { throw 'PyInstaller build failed.' }

Write-Host '3/4 Installing Node dependencies & building React UI...'
& npm.cmd install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'React UI build failed.' }

Write-Host '4/4 Compiling Windows NSIS installer with electron-builder...'
& npx.cmd electron-builder --win nsis
if ($LASTEXITCODE -ne 0) { throw 'electron-builder failed.' }

$exe = Get-ChildItem (Join-Path $root 'dist-installer\DeskPilot-Setup-*.exe') | Sort-Object LastWriteTime -Descending | Select-Object -First 1
Write-Host "SUCCESS! Installer created: $($exe.FullName)"
