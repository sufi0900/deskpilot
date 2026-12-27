$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$testPython = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path $testPython)) { throw 'Run Setup.ps1 first.' }
& $testPython -m pip install 'PyJWT[crypto]>=2.10,<3'
if ($LASTEXITCODE -ne 0) { throw 'Identity validation dependency installation failed.' }
& $testPython -m agent.chatgpt_test
if ($LASTEXITCODE -ne 0) { throw 'ChatGPT plan connection test did not pass. Read the message above.' }
