$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
& py -3.12 --version
if ($LASTEXITCODE -ne 0) { throw 'Install Python 3.12 with the Python launcher first.' }
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { throw 'Install Node.js LTS, reopen PowerShell, then rerun Setup.' }
$agentPython = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
$activeAgentPython = @(Get-CimInstance Win32_Process -Filter "Name='python.exe'" |
    Where-Object { $_.ExecutablePath -and $_.ExecutablePath -eq $agentPython })
if ($activeAgentPython.Count -gt 0) {
    $agentPids = ($activeAgentPython | ForEach-Object { $_.ProcessId }) -join ', '
    throw "The existing PC Voice Agent Python process is still running (PID: $agentPids). Close the app and its backend before updating. No environment was recreated."
}
if (-not (Test-Path $agentPython)) {
    & py -3.12 -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw 'Python environment creation failed.' }
} else {
    & $agentPython --version
    if ($LASTEXITCODE -ne 0) { throw 'The existing Python environment cannot run. No environment was overwritten.' }
    Write-Host 'Reusing the existing Python environment.'
}
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed.' }
& npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'Desktop dependency installation failed.' }
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Interface build failed.' }
Write-Host 'Setup complete. Run Start.ps1. Optional speech input: run Setup-Voice.ps1.'
