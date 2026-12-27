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
  [DllImport("user32")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  // Appuie sur un bouton (1 OK, 2 Annuler, 4 Réessayer) des boîtes de message de ce programme.
  public static void Press(uint want, int id) { EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); var s = new StringBuilder(99); GetClassName(h, s, 99);
    if (p == want && IsWindowVisible(h) && s.ToString() == "#32770") PostMessage(h, 0x111, (IntPtr)id, IntPtr.Zero); return true; }, IntPtr.Zero); }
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
function DataFiles($a) { node --no-warnings diag/marker.mjs $a $Dir }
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
  if ($s -match 'recording') { node diag/cdp.mjs recording | ForEach-Object { Write-Host "  $_" } }
  $before = DataFiles write
  $clock = [Diagnostics.Stopwatch]::StartNew()
  if ($s -match 'flow') { node diag/cdp.mjs update | ForEach-Object { Write-Host "  $_" }; $clock.Restart() }
  else {
    $installerArgs = if ($s -match 'gui') { '/NCRC' } elseif ($s -match 'manual') { '/S' } else { '--updated /S --force-run' }
    Start-Process "$env:TEMP\bench-new.exe" -ArgumentList $installerArgs | Out-Null
  }
  Start-Sleep 1
  $message = ''; $last = ''; $asked = ''; $seen = $false
  while ($clock.Elapsed.TotalSeconds -lt 150) {
    $i = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '--updated|bench-new' -and $_.Name -notmatch "^$Exe\.exe$|old-uninstaller|pwsh|powershell|node" })
    if ($i.Count) { $seen = $true } elseif ($seen -or $clock.Elapsed.TotalSeconds -gt 30) { break }
    foreach ($q in $i) { $t = [W]::Of($q.ProcessId); if ($t) { $message = $t } }
    if ($s -match 'gui') {
      # Double-clic sur l'installateur : OK à la première question, puis Annuler si l'application reste ouverte.
      if ($message -and $message -match 'OK|Retry' -and $message -ne $last) {
        Write-Host "  asked at $([int]$clock.Elapsed.TotalSeconds)s: $message"; Shot "$s-$([int]$clock.Elapsed.TotalSeconds)"; $last = $message; $asked += "$message ; "
        foreach ($q in $i) { [W]::Press($q.ProcessId, $(if ($message -match 'Retry') { 2 } else { 1 })) }
      }
      $message = ''
    }
    if ($message) { Shot $s; break }
    Start-Sleep 1
  }
  $time = [int]$clock.Elapsed.TotalSeconds
  Write-Host "  installer: message='$message' after ${time}s"
  if ($message) { Get-Process 'bench-new', 'installer', 'ActoGraph-v3-x64' -ErrorAction SilentlyContinue | Stop-Process -Force; $i | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }
  Start-Sleep 10; Show 'at the end'
  $running = @(Procs).Count; $version = Version
  & $killed; Start-Sleep 2
  $after = DataFiles read
  Write-Host "  data before: $before"; Write-Host "  data after : $after"
  $files = @(Get-ChildItem $inst -Recurse -File -ErrorAction SilentlyContinue).Count
  $line = "$s => version $version, files $files, message '$asked$message', ${time}s, running $running, data '$after'"
  Write-Host "  RESULT $line"; $summary += $line
}
& $killed
Write-Host '=== SUMMARY ==='; $summary | ForEach-Object { Write-Host $_ }
exit 0
