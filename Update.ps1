$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
Write-Host 'Close the existing PC Voice Agent window before updating.'
& .\Setup.ps1
if (Test-Path 'data\SpeechModel\model.bin') {
    & .\.venv\Scripts\python.exe -m pip install -r requirements-voice.txt
    if ($LASTEXITCODE -ne 0) { throw 'Speech dependency update failed.' }
    Write-Host 'Existing speech model preserved. No model download is needed.'
}
Write-Host 'Update complete. Run Start.ps1.'
