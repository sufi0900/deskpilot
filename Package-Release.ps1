# U9.1 — Safe Release Backup & Packaging Script for PC Voice Agent (v0.38.0)
param(
    [string]$BackupDir = "data\Backups"
)
$ErrorActionPreference = "Stop"
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$targetBackup = Join-Path $PSScriptRoot "$BackupDir\backup-$timestamp"
New-Item -ItemType Directory -Force -Path $targetBackup | Out-Null

foreach ($item in @("data\tasks.sqlite3", "data\work-memory.sqlite3", "data\EnabledFolders.json", "package.json")) {
    $full = Join-Path $PSScriptRoot $item
    if (Test-Path $full) {
        Copy-Item $full -Destination $targetBackup -Force
    }
}
Write-Host "[PC Voice Agent U9.1] Created pre-update backup snapshot at: $targetBackup" -ForegroundColor Green
