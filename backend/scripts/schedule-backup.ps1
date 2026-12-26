param(
  [Parameter(Mandatory)][string]$Directory,
  [Parameter(Mandatory)][string]$ServiceAccount,
  [string]$At = '02:00'
)
$ErrorActionPreference = 'Stop'
$destination = (Resolve-Path -LiteralPath $Directory).Path
if (-not (Test-Path -LiteralPath $destination -PathType Container)) { throw 'Choose an existing protected directory.' }
$time = [datetime]::ParseExact($At,'HH:mm',[cultureinfo]::InvariantCulture)
$node = (Get-Command node.exe -CommandType Application).Source
$script = Join-Path $PSScriptRoot 'backup.cjs'
$arguments = '"{0}" "{1}"' -f $script,$destination.TrimEnd('\')
$action = New-ScheduledTaskAction -Execute $node -Argument $arguments -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -Daily -At $time
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 15)
$principal = New-ScheduledTaskPrincipal -UserId $ServiceAccount -LogonType S4U -RunLevel Limited
Register-ScheduledTask -TaskName 'SmartBiz PostgreSQL backup' -Action $action -Settings $settings -Trigger $trigger -Principal $principal
