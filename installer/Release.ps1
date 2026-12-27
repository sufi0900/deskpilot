<#
.SYNOPSIS
    Bumps DeskPilot version, commits, tags v<Version>, and pushes to trigger GitHub Actions auto-release.
.EXAMPLE
    .\installer\Release.ps1 1.0.1
#>
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^\d+\.\d+\.\d+$')]
    [string]$Version
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (git status --porcelain) {
    throw 'Working tree has uncommitted changes. Commit or stash them first.'
}

$tag = "v$Version"
if (git tag -l $tag) {
    throw "Tag $tag already exists."
}

$pkgPath = Join-Path $root 'package.json'
$pkg = Get-Content $pkgPath -Raw
$pkg = $pkg -replace '"version":\s*"[^"]+"', "`"version`": `"$Version`""
Set-Content $pkgPath -Value $pkg -NoNewline

$readmePath = Join-Path $root 'README.md'
if (Test-Path $readmePath) {
    $readme = Get-Content $readmePath -Raw
    $readme = $readme -replace 'DeskPilot-Setup-\d+\.\d+\.\d+\.exe', "DeskPilot-Setup-$Version.exe"
    Set-Content $readmePath -Value $readme -NoNewline
}

git add package.json README.md
git commit -m "Release $tag"
git tag -a $tag -m "DeskPilot $tag"
git push origin main
git push origin $tag

Write-Host "Pushed $tag! GitHub Actions is now building DeskPilot-Setup-$Version.exe and publishing the release."
Write-Host "Watch progress at: https://github.com/sufi0900/deskpilot/actions"
