# U9.1 — Safe Rollback Script for PC Voice Agent (v0.38.0)
param(
    [Parameter(Mandatory=$true)][string]$BackupFolder
)
$ErrorActionPreference = "Stop"
if (-not (Test-Path $BackupFolder)) {
    throw "Backup folder not found: $BackupFolder"
}
foreach ($file in @("tasks.sqlite3", "work-memory.sqlite3", "EnabledFolders.json")) {
    $src = Join-Path $BackupFolder $file
    if (Test-Path $src) {
        Copy-Item $src -Destination (Join-Path $PSScriptRoot "data\$file") -Force
    }
}
Write-Host "[PC Voice Agent U9.1] Restored data snapshot from $BackupFolder. Interrupted tasks will pause for reconciliation on next start." -ForegroundColor Yellow
