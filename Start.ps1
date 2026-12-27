$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path '.venv\Scripts\python.exe') -or -not (Test-Path 'node_modules\electron') -or -not (Test-Path 'dist\index.html')) { throw 'Run Setup.ps1 first.' }
& npm.cmd start
