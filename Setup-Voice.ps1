param(
    [ValidateSet('tiny.en','base.en','base','small.en','small','distil-large-v3','medium','large-v3-turbo','large-v3')]
    [string]$Model = 'base.en'
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path '.venv\Scripts\python.exe')) { throw 'Run Setup.ps1 first.' }
& .\.venv\Scripts\python.exe -m pip install -r requirements-voice.txt
if ($LASTEXITCODE -ne 0) { throw 'Speech dependency installation failed. Existing model was kept.' }
if ($Model.EndsWith('.en')) { Write-Host 'English-only model selected. Choose small/base/large-v3-turbo for Urdu or mixed speech.' }
Write-Host 'Close PC Voice Agent before replacing a model. Larger models can be much slower on CPU.'
$stage = Join-Path $PSScriptRoot ('data\SpeechModel-download-' + [guid]::NewGuid().ToString('N'))
$backup = Join-Path $PSScriptRoot ('data\SpeechModel-backup-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage -Force | Out-Null
$env:PCVA_MODEL_NAME = $Model
$env:PCVA_MODEL_STAGE = $stage
try {
    Write-Host "Downloading '$Model' separately; the installed model stays available if downloading fails."
    & .\.venv\Scripts\python.exe -c "import os,json; from faster_whisper.utils import download_model; from pathlib import Path; p=Path(os.environ['PCVA_MODEL_STAGE']); download_model(os.environ['PCVA_MODEL_NAME'], output_dir=str(p)); assert (p/'model.bin').is_file() and (p/'config.json').is_file(); (p/'pcva-model.json').write_text(json.dumps({'model':os.environ['PCVA_MODEL_NAME']}),encoding='utf-8')"
    if ($LASTEXITCODE -ne 0) { throw 'Speech model download failed. Existing model was kept.' }
    if (Test-Path 'data\SpeechModel') { Move-Item 'data\SpeechModel' $backup }
    try { Move-Item $stage 'data\SpeechModel' }
    catch {
        if ((Test-Path $backup) -and -not (Test-Path 'data\SpeechModel')) { Move-Item $backup 'data\SpeechModel' }
        throw
    }
    if (Test-Path $backup) { Remove-Item -Recurse -Force $backup }
    Write-Host "Speech setup complete ($Model). Restart the agent."
}
finally {
    if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
    Remove-Item Env:PCVA_MODEL_NAME -ErrorAction SilentlyContinue
    Remove-Item Env:PCVA_MODEL_STAGE -ErrorAction SilentlyContinue
}
