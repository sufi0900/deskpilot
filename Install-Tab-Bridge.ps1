param([Parameter(Mandatory=$true)][ValidatePattern('^[a-p]{32}$')][string]$ExtensionId, [ValidateSet('Chrome','Edge','Brave')][string]$Browser='Chrome')
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if (!(Test-Path '.venv\Scripts\python.exe')) { throw 'Run Setup.ps1 first.' }
New-Item -ItemType Directory -Path data -Force | Out-Null
$launcher=Join-Path $PSScriptRoot 'data\tab-host.cmd'
# Percent signs in CMD paths are not supported by this prototype launcher.
if ($PSScriptRoot.Contains('%')) { throw 'Move the app to a path without percent signs.' }
$command='@echo off'+"`r`n"+'"'+$PSScriptRoot+'\.venv\Scripts\python.exe" "'+$PSScriptRoot+'\agent\tab_host.py" %*'+"`r`n"
[IO.File]::WriteAllText($launcher,$command,[Text.Encoding]::Default)
$manifest=Join-Path $PSScriptRoot 'data\tab-host.json'
if (Test-Path $manifest) { $existing=Get-Content $manifest -Raw | ConvertFrom-Json; $origins=@($existing.allowed_origins)+@("chrome-extension://$ExtensionId/") | Select-Object -Unique } else { $origins=@("chrome-extension://$ExtensionId/") }
@{name='com.pcvoiceagent.tabs';description='PC Voice Agent tab observation';path=$launcher;type='stdio';allowed_origins=@($origins)} | ConvertTo-Json | Set-Content -Encoding UTF8 $manifest
$browserKeys=@{Chrome='Google\Chrome';Edge='Microsoft\Edge';Brave='BraveSoftware\Brave-Browser'}
$key='HKCU:\Software\'+$browserKeys[$Browser]+'\NativeMessagingHosts\com.pcvoiceagent.tabs'
New-Item $key -Force | Out-Null
Set-Item $key $manifest
Write-Host 'Installed for this Windows user. Open the extension and enable sharing, then Refresh connection.'
