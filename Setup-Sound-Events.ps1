$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path '.venv\Scripts\python.exe')) { throw 'Run Setup.ps1 and Setup-Voice.ps1 first.' }
& .\.venv\Scripts\python.exe -m pip install -r requirements-sound-events.txt
if ($LASTEXITCODE -ne 0) { throw 'Sound-event dependency installation failed.' }
& .\.venv\Scripts\python.exe scripts/setup_sound_events.py
if ($LASTEXITCODE -ne 0) { throw 'Sound-event model download or checksum verification failed.' }
Write-Host 'Sound-event setup complete. Close and restart PC Voice Agent.'
