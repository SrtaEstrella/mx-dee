# Launch Mx. Dee: start the gateway in the background (if not already running).
# No window is opened by default; use the installed Edge app from the Start menu.
# Pass -Open to focus an existing app window or open one when none exists.
# Started by MxDeeLauncher.exe, a windowless wrapper for the login shortcut.
#
# ASCII only: Windows PowerShell parses .ps1 files without a UTF-8 BOM as ANSI.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\launch.ps1
#   powershell ... -File scripts\launch.ps1 -Port 8317
#   powershell ... -File scripts\launch.ps1 -Open

param(
  [int]$Port = 0,
  [switch]$Open
)

$ErrorActionPreference = 'Stop'

# 脚本位于 scripts\，项目根目录是它的上一级
$root = Split-Path -Parent $PSScriptRoot

# config/app.json 里的端口是界面可改的默认值，命令行参数优先
$appConfig = $null
try {
  $appConfig = Get-Content (Join-Path $root 'config\app.json') -Raw -ErrorAction Stop | ConvertFrom-Json
} catch {
  $appConfig = $null
}
if ($Port -le 0) {
  $Port = if ($appConfig -and $appConfig.port) { [int]$appConfig.port } else { 8090 }
}

$url = "http://127.0.0.1:$Port/"
$logDir = Join-Path $root 'logs'
$logOut = Join-Path $logDir 'gateway.log'
$logErr = Join-Path $logDir 'gateway.err.log'
$logLaunch = Join-Path $logDir 'launch.log'

function Write-LaunchLog([string]$Text) {
  try {
    if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }
    "[$(Get-Date -Format o)] $Text" | Out-File -FilePath $logLaunch -Encoding utf8 -Append
  } catch { }
}

# 先记一笔，登录时是否真的被拉起可以事后核对
Write-LaunchLog "launch.ps1 invoked (port arg: $Port, open: $Open)"

function Show-Message([string]$Text) {
  Write-LaunchLog "MESSAGE: $Text"
  try {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show($Text, 'Mx. Dee')
  } catch {
    Write-Host $Text
  }
}

function Focus-ExistingClient {
  # The app window's title comes from index.html and stays "Mx. Dee".
  # Enumerate top-level windows directly: Get-Process.MainWindowTitle often misses
  # Edge windows because the browser process has several windows.
  try {
    Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class MdFocus {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  public static IntPtr Find(string title) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new System.Text.StringBuilder(256);
      GetWindowText(h, sb, 256);
      if (sb.ToString() == title) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static void Focus(IntPtr h) {
    if (IsIconic(h)) ShowWindowAsync(h, 9);
    SetForegroundWindow(h);
  }
}
'@
    $handle = [MdFocus]::Find('Mx. Dee')
    if ($handle -eq [IntPtr]::Zero) {
      return $false
    }
    [MdFocus]::Focus($handle)
    Write-LaunchLog 'client window already open, focused it'
    return $true
  } catch {
    return $false
  }
}

function Open-Client {
  # 已有应用窗口时只把它调到前台，不再新开一个
  if (Focus-ExistingClient) { return }
  # 优先用 Chromium 的应用模式打开：独立窗口、没有地址栏，与覆盖式标题栏布局一致
  $roots = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) | Where-Object { $_ }
  $candidates = @()
  foreach ($root in $roots) {
    $candidates += Join-Path $root 'Microsoft\Edge\Application\msedge.exe'
    $candidates += Join-Path $root 'Google\Chrome\Application\chrome.exe'
  }
  # 不按下标取：单元素管道结果会被当成字符串，$x[0] 会变成首字符
  $exe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($exe) {
    Start-Process -FilePath $exe -ArgumentList "--app=$url"
    return
  }
  Start-Process $url
}

function Test-Gateway {
  try {
    $response = Invoke-WebRequest -Uri ($url + 'api/health') -UseBasicParsing -TimeoutSec 2
    return ($response.StatusCode -eq 200 -and $response.Content -match '"ok"\s*:\s*true')
  } catch {
    return $false
  }
}

function Start-Gateway {
  if (Test-Gateway) {
    Write-LaunchLog 'gateway already running'
    return $true
  }

  $distIndex = Join-Path $root 'chat-demo\dist\index.html'
  if (-not (Test-Path $distIndex)) {
    Show-Message "Build output not found:`n$distIndex`n`nRun this first:`n  bash scripts/build.sh"
    return $false
  }

  $node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
  if (-not $node) {
    Show-Message 'node.exe not found on PATH.'
    return $false
  }

  # Keys missing from the process environment are taken from the User scope
  foreach ($name in @('DEEPSEEK_API_KEY', 'OCGO_API_KEY')) {
    if (-not [Environment]::GetEnvironmentVariable($name, 'Process')) {
      $value = [Environment]::GetEnvironmentVariable($name, 'User')
      if ($value) { Set-Item -Path "env:$name" -Value $value }
    }
  }

  if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }

  # 重定向会清空日志，先把上一轮留一份，便于事后排查
  if (Test-Path $logOut) {
    Move-Item -Force $logOut (Join-Path $logDir 'gateway.prev.log') -ErrorAction SilentlyContinue
  }
  if (Test-Path $logErr) {
    Move-Item -Force $logErr (Join-Path $logDir 'gateway.prev.err.log') -ErrorAction SilentlyContinue
  }

  Write-LaunchLog "starting $node server.mjs --port $Port"
  # Node and cmd are console programs. A hidden window is still a top-level
  # ConsoleWindowClass window; some window managers list it as a phantom entry.
  # Let cmd redirect the logs and use CreateNoWindow so the process has no
  # window at all (rather than Start-Process -WindowStyle Hidden).
  $server = Join-Path $root 'server.mjs'
  $commandLine = '"' + $node + '" "' + $server + '" --port ' + $Port `
    + ' > "' + $logOut + '" 2> "' + $logErr + '"'
  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = $env:ComSpec
  $startInfo.Arguments = '/d /s /c "' + $commandLine + '"'
  $startInfo.WorkingDirectory = $root
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  [System.Diagnostics.Process]::Start($startInfo) | Out-Null

  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 250
    if (Test-Gateway) {
      Write-LaunchLog 'gateway ready'
      return $true
    }
  }

  $detail = ''
  if (Test-Path $logErr) { $detail = (Get-Content $logErr -Tail 15) -join "`n" }
  Show-Message "Gateway did not start on port $Port.`n`n$detail`n`nLogs: $logDir"
  return $false
}

try {
  if (Start-Gateway) {
    if ($Open) { Open-Client }
    exit 0
  }
  exit 1
} catch {
  Show-Message ("launch failed: " + $_.Exception.Message)
  exit 1
}
