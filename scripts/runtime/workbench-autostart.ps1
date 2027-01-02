param(
  [ValidateSet('Install', 'Status', 'Remove')][string]$Action = 'Status'
)

$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$taskName = "Jianzi-Workbench-$($user.User.Value)"
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue

if ($Action -eq 'Status') {
  if ($existing) { $existing | Select-Object TaskName, State }
  else { Write-Output 'Autostart task is not installed.' }
  exit 0
}

if ($Action -eq 'Remove') {
  if ($existing) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Output 'Autostart task removed. Any running server is left running.'
  } else { Write-Output 'Autostart task is not installed.' }
  exit 0
}

# Resolve Node during installation. Do not download software at logon.
$node = Get-Command node.exe -ErrorAction SilentlyContinue
$localNode = Get-ChildItem -Path (Join-Path $projectRoot '.node-runtime\node-v*\node.exe') -ErrorAction SilentlyContinue | Select-Object -First 1
$nodePath = $null
foreach ($candidate in @($node.Source, $localNode.FullName)) {
  if (-not $candidate) { continue }
  $major = & $candidate -p "process.versions.node.split('.')[0]"
  if ($LASTEXITCODE -eq 0 -and [int]$major -ge 24) { $nodePath = $candidate; break }
}
if (-not $nodePath) { throw 'Node.js 24+ is required. Run the normal setup first.' }

$runner = Join-Path $PSScriptRoot 'run-workbench-autostart.ps1'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$runner`" -NodePath `"$nodePath`""
$taskAction = New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $projectRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user.Name
$principal = New-ScheduledTaskPrincipal -UserId $user.Name -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $taskAction -Trigger $trigger -Principal $principal -Settings $settings -Description 'Start Jianzi Workbench when this user signs in.' -Force | Out-Null
Write-Output "Autostart task installed: $taskName. It will run at the next sign-in."
