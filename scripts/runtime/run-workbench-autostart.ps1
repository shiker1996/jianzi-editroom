param([Parameter(Mandatory = $true)][string]$NodePath)

$ErrorActionPreference = 'Continue'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$logDirectory = Join-Path $projectRoot 'logs'
New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
Set-Location -LiteralPath $projectRoot

# Keep the task attached to the server so Task Scheduler can track its lifetime.
& $NodePath (Join-Path $PSScriptRoot 'start-server.mjs') *>> (Join-Path $logDirectory 'autostart.log')
exit $LASTEXITCODE
