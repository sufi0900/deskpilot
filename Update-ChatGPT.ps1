$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path '.\.venv\Scripts\python.exe')) { throw 'Run Setup.ps1 first.' }
& .\.venv\Scripts\python.exe -m pip install 'PyJWT[crypto]>=2.10,<3'
if ($LASTEXITCODE -ne 0) { throw 'ChatGPT dependency installation failed.' }
Write-Host 'ChatGPT update ready. Run Start.ps1, then choose ChatGPT Plan and sign in.'

