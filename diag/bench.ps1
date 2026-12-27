param([string]$Old, [string]$New, [string]$Scenarios, [string]$Exe = 'ActoGraph-v3', [string]$Dir = 'actograph', [string]$Shots = 'shots')
$ErrorActionPreference = 'Continue'
New-Item -ItemType Directory -Force $Shots | Out-Null
$inst = Join-Path $env:LOCALAPPDATA "Programs\$Dir"
$main = Join-Path $inst "$Exe.exe"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W {
  delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32")] static extern bool EnumChildWindows(IntPtr h, P p, IntPtr l);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  static string T(IntPtr h) { var s = new StringBuilder(1000); GetWindowText(h, s, 1000); return s.ToString(); }
  public static string Of(uint want) {
    var r = new List<string>();
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p);
      if (p == want && IsWindowVisible(h)) { r.Add("[" + T(h) + "]"); EnumChildWindows(h, (c, m) => { var t = T(c); if (t != "") r.Add(t); return true; }, IntPtr.Zero); } return true; }, IntPtr.Zero);
    return string.Join(" | ", r);
  }
}
'@
function Procs { @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($inst) }) }
function Show($label) { $p = Procs; Write-Host "  $label : $($p.Count) process"; $p | ForEach-Object { $c = "$($_.CommandLine)"; Write-Host "    $($_.ProcessId) $($c.Substring(0, [Math]::Min(170, $c.Length)))" } }
function Version { if (Test-Path $main) { (Get-Item $main).VersionInfo.ProductVersion } else { 'ABSENT' } }
function Shot($n) { try { $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $i = New-Object Drawing.Bitmap $b.Width, $b.Height; $g = [Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.X, $b.Y, 0, 0, $i.Size); $i.Save((Join-Path (Resolve-Path $Shots) "$n.png")) } catch { Write-Host "  no shot $_" } }
function StartApp { Start-Process $main -ArgumentList '--remote-debugging-port=9333' -WorkingDirectory $inst; node diag/cdp.mjs wait | ForEach-Object { Write-Host "  $_" } }
function Locked { # Fichiers que Windows refuse de renommer, comme le désinstalleur.
  Get-ChildItem $inst -Recurse -File | ForEach-Object { $t = Join-Path $env:TEMP ('r' + [guid]::NewGuid()); try { [IO.File]::Move($_.FullName, $t); [IO.File]::Move($t, $_.FullName) } catch { $_.TargetObject; $n = $_.Exception.InnerException.Message; "    " + $n } } | Select-Object -First 8 }
function DataFiles { Get-ChildItem $env:APPDATA -Recurse -File -Include 'actograph.sqlite', '*.sqlite' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -match '(?i)actograph' } | ForEach-Object { "$($_.FullName.Substring($env:APPDATA.Length)) $($_.Length) $((Get-FileHash $_.FullName).Hash.Substring(0,12))" } }
$killed = { Get-Process $Exe, 'old-uninstaller', 'bench-new', 'installer' -ErrorAction SilentlyContinue | Stop-Process -Force; Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'bridge-parent' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force } }
Copy-Item $New "$env:TEMP\bench-new.exe" -Force
$summary = @()
foreach ($s in $Scenarios.Split(',')) {
  Write-Host "=== $s ==="
  & $killed; & $killed; Start-Sleep 2
  Remove-Item $inst -Recurse -Force -ErrorAction SilentlyContinue
  $p = Start-Process $Old -ArgumentList '/S' -PassThru -Wait
  Write-Host "  old installed: $(Version) (exit $($p.ExitCode))"
  Remove-Item env:RESPAWN -ErrorAction SilentlyContinue
  if ($s -match 'app|flow|closed') { StartApp; Show 'open' }
  if ($s -match 'closed') { node diag/cdp.mjs exit | Out-Null; 1..12 | ForEach-Object { if (@(Procs).Count) { Start-Sleep 1 } }; Show 'after closing' }
  if ($s -match 'bridge') {
    if ($s -match 'respawn') { $env:RESPAWN = '1' }
    $bridge = Join-Path $env:TEMP 'bridge-copy.cjs'
    Copy-Item (Join-Path $inst 'resources\src-electron\extra-resources\api\actograph-mcp-bridge.cjs') $bridge -Force
    Start-Process node -ArgumentList 'diag/bridge-parent.mjs', "`"$main`"", "`"$bridge`"" -WindowStyle Hidden
    Start-Sleep 4; Show 'bridge'
    if ($s -eq 'bridge') { Write-Host '  files that cannot be renamed:'; Locked | ForEach-Object { Write-Host $_ } }
  }
  $before = DataFiles
  $clock = [Diagnostics.Stopwatch]::StartNew()
  if ($s -match 'flow') { node diag/cdp.mjs update | ForEach-Object { Write-Host "  $_" }; $clock.Restart() }
  else {
    $installerArgs = if ($s -match 'manual') { '/S' } else { '--updated /S --force-run' }
    Start-Process "$env:TEMP\bench-new.exe" -ArgumentList $installerArgs | Out-Null
  }
  Start-Sleep 1
  $message = ''; $seen = $false
  while ($clock.Elapsed.TotalSeconds -lt 150) {
    $i = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '--updated|bench-new' -and $_.Name -notmatch "^$Exe\.exe$|old-uninstaller|pwsh|powershell|node" })
    if ($i.Count) { $seen = $true } elseif ($seen -or $clock.Elapsed.TotalSeconds -gt 30) { break }
    foreach ($q in $i) { $t = [W]::Of($q.ProcessId); if ($t) { $message = $t } }
    if ($message) { Shot $s; break }
    Start-Sleep 1
  }
  $time = [int]$clock.Elapsed.TotalSeconds
  Write-Host "  installer: message='$message' after ${time}s"
  if ($message) { Get-Process 'bench-new', 'installer', 'ActoGraph-v3-x64' -ErrorAction SilentlyContinue | Stop-Process -Force; $i | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }
  Start-Sleep 10; Show 'at the end'
  $after = DataFiles
  Write-Host "  data before: $($before -join '; ')"; Write-Host "  data after : $($after -join '; ')"
  $files = @(Get-ChildItem $inst -Recurse -File -ErrorAction SilentlyContinue).Count
  $line = "$s => version $(Version), files $files, message '$message', ${time}s, running $(@(Procs).Count)"
  Write-Host "  RESULT $line"; $summary += $line
}
& $killed
Write-Host '=== SUMMARY ==='; $summary | ForEach-Object { Write-Host $_ }
exit 0
