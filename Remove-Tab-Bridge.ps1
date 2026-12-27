$ErrorActionPreference='Stop'
Remove-Item 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.pcvoiceagent.tabs' -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $PSScriptRoot 'data\browser-tabs.json') -Force -ErrorAction SilentlyContinue
Write-Host 'Tab observation registration and snapshot removed. Remove the extension in Chrome too.'
