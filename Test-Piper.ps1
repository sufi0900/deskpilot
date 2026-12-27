$ErrorActionPreference = 'Stop'
$Python = Join-Path $PSScriptRoot '.piper-venv\Scripts\python.exe'
if (-not (Test-Path $Python)) { throw 'Run Setup-Piper.ps1 first.' }
& $Python (Join-Path $PSScriptRoot 'scripts\test_piper.py')
if ($LASTEXITCODE -ne 0) { throw 'Piper qualification failed. Copy the error above; do not select it as your default yet.' }
