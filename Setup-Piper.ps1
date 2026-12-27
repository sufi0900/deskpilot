param([string]$ModelRoot = (Join-Path $PSScriptRoot 'models\piper'))
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$BasePython = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path $BasePython)) { throw 'Run Setup.ps1 first (Python 3.12 is required).' }
$Python = Join-Path $PSScriptRoot '.piper-venv\Scripts\python.exe'
if (-not (Test-Path $Python)) {
    & $BasePython -m venv (Join-Path $PSScriptRoot '.piper-venv')
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the separate Piper environment.' }
}
& $Python -m pip install 'piper-tts==1.3.0'
if ($LASTEXITCODE -ne 0) { throw 'Piper installation failed. No provider settings were changed. Check Windows/Python compatibility and the pip error.' }
& $Python -c "from piper import PiperVoice, SynthesisConfig; import onnxruntime; print('Piper CPU imports passed')"
if ($LASTEXITCODE -ne 0) { throw 'Piper CPU runtime did not load on this PC.' }
$DataRoot = if ($env:VOICE_AGENT_DATA) { $env:VOICE_AGENT_DATA } else { Join-Path $PSScriptRoot 'data' }
& $Python (Join-Path $PSScriptRoot 'scripts\setup_piper.py') --models $ModelRoot --settings (Join-Path $DataRoot 'piper-settings.json')
if ($LASTEXITCODE -ne 0) { throw 'Voice download/check failed. Retry Setup-Piper.ps1. Existing selections remain unchanged.' }
Write-Host 'Setup complete. Run .\Test-Piper.ps1, then restart the app. Select Assistant Provider > Voice output > Piper.'
Write-Host 'Runtime: GPL-3.0. Individual voice model cards are saved beside models. Review these before redistribution.'
