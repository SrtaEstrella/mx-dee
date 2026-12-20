# Create Windows shortcuts for Mx. Dee.
#
#   -Startup  also place a shortcut in the Startup folder, so the gateway is up
#             after logon and the installed PWA opens instantly.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\make-shortcut.ps1
#   powershell ... -File scripts\make-shortcut.ps1 -Startup

param([switch]$Startup)

$ErrorActionPreference = 'Stop'

# 脚本位于 scripts\，项目根目录是它的上一级
$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $PSScriptRoot 'MxDeeLauncher.exe'
$launcherSource = Join-Path $PSScriptRoot 'MxDeeLauncher.cs'
$icon = Join-Path $root 'assets\mxdee.ico'

# 这是一份 GUI 子系统的小入口程序，登录启动时不经过 wscript / PowerShell /
# 隐藏控制台，避免窗口管理器把隐藏的 ConsoleWindowClass 当成应用窗口。
if (-not (Test-Path $target) -or (Get-Item $launcherSource).LastWriteTimeUtc -gt (Get-Item $target).LastWriteTimeUtc) {
  $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
  if (-not (Test-Path $compiler)) {
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
  }
  if (-not (Test-Path $compiler)) { throw 'The .NET Framework C# compiler is required to build MxDeeLauncher.exe.' }
  & $compiler /nologo /target:winexe /out:$target $launcherSource
  if ($LASTEXITCODE -ne 0) { throw 'Failed to build MxDeeLauncher.exe.' }
}

if (-not (Test-Path $target)) { throw "Missing $target" }
if (-not (Test-Path $icon)) { throw "Missing $icon (run the icon generator first)" }

$shell = New-Object -ComObject WScript.Shell

function New-Shortcut([string]$LinkPath) {
  $link = $shell.CreateShortcut($LinkPath)
  $link.TargetPath = $target
  $link.Arguments = ''
  $link.WorkingDirectory = $root
  $link.IconLocation = $icon + ',0'
  $link.Description = 'Mx. Dee - local chat client'
  $link.WindowStyle = 1
  $link.Save()
  Write-Host "Created $LinkPath"
}

New-Shortcut (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Mx. Dee.lnk')

if ($Startup) {
  New-Shortcut (Join-Path ([Environment]::GetFolderPath('Startup')) 'Mx. Dee.lnk')
  Write-Host 'The gateway will start automatically after logon.'
}
