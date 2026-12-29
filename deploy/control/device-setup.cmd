<# : TAQAT - set up this Windows PC to send the camera to the stream server. Double-click it.
@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "$f = '%~f0'; iex ([IO.File]::ReadAllText($f, [Text.Encoding]::UTF8))"
echo.
pause
exit /b
#>
# Made by the dashboard (الإعدادات والأمان > أجهزة البث) for one server, with a one-time code valid 30 minutes.
# 1. creates this PC's SSH key (%USERPROFILE%\.ssh\taqat_stream) if there is none
# 2. adds its PUBLIC key to the server with the one-time code (the private key never leaves this PC)
# 3. writes %USERPROFILE%\TAQAT-Stream\camera-tunnel.cmd and a desktop shortcut "TAQAT Camera Tunnel"
$ErrorActionPreference = 'Stop'
$Origin = '__ORIGIN__'; $Server = '__HOST__'; $User = '__USER__'; $Token = '__TOKEN__'
$Dir = Join-Path $env:USERPROFILE 'TAQAT-Stream'
$Key = Join-Path $env:USERPROFILE '.ssh\taqat_stream'
function Step($t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Yellow }
function Done($t) { Write-Host "   OK  $t" -ForegroundColor Green }
# Desktop shortcuts through IShellLinkW: WScript.Shell cannot save to a folder with a non-English name (e.g. OneDrive\سطح المكتب)
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public static class TaqatLnk {
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink {}
  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
  interface IShellLinkW {
    void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder f, int c, IntPtr fd, int fl);
    void GetIDList(out IntPtr p); void SetIDList(IntPtr p);
    void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int c); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int c); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int c); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetHotkey(out short h); void SetHotkey(short h); void GetShowCmd(out int c); void SetShowCmd(int c);
    void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int c, out int i); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
    void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, int r); void Resolve(IntPtr h, int f); void SetPath([MarshalAs(UnmanagedType.LPWStr)] string f);
  }
  public static void Save(string lnk, string target, string args, string dir, string icon, string desc, int show) {
    var l = (IShellLinkW)new ShellLink();
    l.SetPath(target); l.SetArguments(args ?? ""); l.SetWorkingDirectory(dir ?? ""); l.SetDescription(desc ?? ""); l.SetShowCmd(show);
    if (!String.IsNullOrEmpty(icon)) l.SetIconLocation(icon, 0);
    ((System.Runtime.InteropServices.ComTypes.IPersistFile)l).Save(lnk, true);
  }
}
"@
# on the desktop; if that fails, next to the files in %USERPROFILE%\TAQAT-Stream (the setup goes on either way)
function Shortcut($name, $target, $arguments, $icon, $desc, $show) {
  $desk = [Environment]::GetFolderPath('Desktop')
  foreach ($where in @($desk, $Dir)) {
    if (-not $where) { continue }
    try { [TaqatLnk]::Save((Join-Path $where "$name.lnk"), $target, $arguments, $Dir, $icon, $desc, $show); Done "shortcut: $name ($where)"; return }
    catch { Write-Host "   could not save the shortcut in $where" -ForegroundColor DarkYellow }
  }
  Write-Host "   No shortcut for ${name}: run $target $arguments" -ForegroundColor Red
}

Write-Host "TAQAT camera setup for $Server" -ForegroundColor Cyan

Step 'SSH client'
if (-not (Get-Command ssh -ErrorAction SilentlyContinue) -or -not (Get-Command ssh-keygen -ErrorAction SilentlyContinue)) {
  Write-Host '   OpenSSH Client is missing. Install it: Settings > Apps > Optional features > Add > OpenSSH Client, then run this file again.' -ForegroundColor Red
  exit 1
}
Done 'found'

Step 'Key of this PC'
New-Item -ItemType Directory -Force (Split-Path $Key) | Out-Null
if (Test-Path $Key) { Done "already there: $Key" }
else {
  cmd /c ('ssh-keygen -q -t ed25519 -N "" -C "' + $env:COMPUTERNAME + ' taqat" -f "' + $Key + '"')
  if (-not (Test-Path "$Key.pub")) { Write-Host '   Could not create the key.' -ForegroundColor Red; exit 1 }
  Done "created: $Key"
}
$Pub = (Get-Content "$Key.pub" -Raw).Trim()

Step 'Add this PC to the server'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$body = [Text.Encoding]::UTF8.GetBytes((@{ token = $Token; name = $env:COMPUTERNAME; key = $Pub } | ConvertTo-Json -Compress))
try {
  $r = Invoke-RestMethod -Method Post -Uri "$Origin/api/devices/enroll" -Headers @{ 'X-Taqat' = '1' } -ContentType 'application/json; charset=utf-8' -Body $body
  Done ("added as: " + $r.name)
} catch {
  $why = $_.ErrorDetails.Message
  if (-not $why -and $_.Exception.Response) { try { $why = (New-Object IO.StreamReader($_.Exception.Response.GetResponseStream(), [Text.Encoding]::UTF8)).ReadToEnd() } catch {} }
  try { $why = ($why | ConvertFrom-Json).error } catch {}
  if (-not $why) { $why = $_.Exception.Message }
  if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 403) { $why = 'this file was already used or is older than 30 minutes: download a new one from the dashboard' }
  if ($why -match 'مضاف من قبل') { Done 'this PC is already on the server' }
  else {
    Set-Clipboard -Value $Pub
    Write-Host "   Not added automatically: $why" -ForegroundColor Red
    Write-Host '   The public key is now copied: paste it in the dashboard (Settings > streaming devices) and press add.' -ForegroundColor Red
  }
}

Step 'Camera tunnel'
New-Item -ItemType Directory -Force $Dir | Out-Null
$tunnel = @"
@echo off
chcp 65001 >nul
title TAQAT - camera tunnel to $Server
rem Keeps an SSH tunnel to the stream server so OBS can send the camera. Made by the TAQAT setup file.
echo ==================================================
echo  TAQAT camera tunnel to $Server
echo  Keep this window open while OBS sends the camera.
echo  OBS: server rtmp://127.0.0.1:19350/  key: cam
echo ==================================================
:loop
echo [%time%] connecting...
ssh -N -o ExitOnForwardFailure=yes -o IdentitiesOnly=yes -o PreferredAuthentications=publickey -o PasswordAuthentication=no -o StrictHostKeyChecking=accept-new -o KbdInteractiveAuthentication=no -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o ConnectTimeout=15 -i "%USERPROFILE%\.ssh\taqat_stream" -L 19350:127.0.0.1:1935 $User@$Server
echo [%time%] tunnel dropped, reconnecting in 3 seconds...
echo   "Permission denied (publickey)" = the server does not accept this PC yet: check it is in the dashboard devices list, and the server SSH setup (docs/DEPLOY.md).
timeout /t 3 /nobreak >nul
goto loop
"@
$cmd = Join-Path $Dir 'camera-tunnel.cmd'
[IO.File]::WriteAllText($cmd, ($tunnel -replace "`r?`n", "`r`n"), (New-Object Text.UTF8Encoding $false))
Shortcut 'TAQAT Camera Tunnel' $cmd '' '' "TAQAT camera tunnel to $Server" 1

Step 'OBS'
$ObsExe = Join-Path $env:ProgramFiles 'obs-studio\bin\64bit\obs64.exe'
if (-not (Test-Path $ObsExe)) {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host '   OBS Studio is not installed: installing it with winget (from the official winget source)...'
    winget install --id OBSProject.OBSStudio -e --source winget --accept-package-agreements --accept-source-agreements
  }
  if (-not (Test-Path $ObsExe)) { Write-Host '   Install OBS Studio from obsproject.com, then run this file again (it is valid 30 minutes; after that download a new one).' -ForegroundColor Red; exit 1 }
}
while (Get-Process obs64 -ErrorAction SilentlyContinue) { Read-Host '   OBS is open: close it (it rewrites its settings when it exits), then press Enter' | Out-Null }
$Obs = Join-Path $env:APPDATA 'obs-studio'
$Prof = Join-Path $Obs 'basic\profiles\TAQAT_Camera'; $Scenes = Join-Path $Obs 'basic\scenes'; $Back = Join-Path $Obs 'basic\scenes-backup'
New-Item -ItemType Directory -Force $Prof, $Scenes, $Back | Out-Null
$utf8 = New-Object Text.UTF8Encoding $false
function Put($file, $b64) { [IO.File]::WriteAllBytes($file, [Convert]::FromBase64String($b64)) }
# profile: 720p30 (the canvas stays 1920x1080, OBS scales the output), CBR 3000, reconnect, and the stream goes to the tunnel: rtmp://127.0.0.1:19350/ key cam
Put (Join-Path $Prof 'basic.ini') '__OBS_BASIC__'
Put (Join-Path $Prof 'service.json') '__OBS_SERVICE__'
Put (Join-Path $Prof 'streamEncoder.json') '__OBS_ENCODER__'
# use the graphics card's encoder when there is one, to keep the CPU free (no B-frames: the server plays it over WebRTC)
$gpu = (Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object Name) -join ' '
$obsMajor = (Get-Item $ObsExe).VersionInfo.FileMajorPart
$enc = $null
if ($gpu -match 'NVIDIA') { $enc = @{ id = $(if ($obsMajor -ge 31) { 'obs_nvenc_h264_tex' } else { 'jim_nvenc' }); name = 'NVIDIA NVENC'; s = '{ "rate_control": "CBR", "bitrate": 3000, "keyint_sec": 1, "preset2": "p4", "tune": "ll", "multipass": "disabled", "profile": "high", "bf": 0 }' } }
elseif ($gpu -match 'Intel') { $enc = @{ id = 'obs_qsv11_v2'; name = 'Intel Quick Sync'; s = '{ "rate_control": "CBR", "bitrate": 3000, "keyint_sec": 1, "target_usage": "TU4", "profile": "high", "bframes": 0, "latency": "ultra-low" }' } }
elseif ($gpu -match 'AMD|Radeon') { $enc = @{ id = 'h264_texture_amf'; name = 'AMD AMF'; s = '{ "rate_control": "CBR", "bitrate": 3000, "keyint_sec": 1, "preset": "speed", "profile": "high", "bf": 0 }' } }
if ($enc) {
  $ini = Join-Path $Prof 'basic.ini'
  [IO.File]::WriteAllText($ini, ([IO.File]::ReadAllText($ini) -replace '(?m)^Encoder=obs_x264', ('Encoder=' + $enc.id)), $utf8)
  [IO.File]::WriteAllText((Join-Path $Prof 'streamEncoder.json'), $enc.s, $utf8)
} else { $enc = @{ name = 'x264 (CPU)' } }
Done ('profile "TAQAT Camera": 720p 30fps, 3000 kbps, ' + $enc.name + ', to rtmp://127.0.0.1:19350/ key cam')
# scenes: this PC's first camera and its main screen (OBS finds the screen by its id, read by primary-monitor below)
$Launcher = Join-Path $Dir 'start-obs.ps1'
$launch = @'
# Opens OBS on the TAQAT profile and scenes. First points «التقاط الشاشة» at this PC's main screen:
# its Windows id can change between starts, and OBS then shows nothing in the screen scenes.
# Then waits for the camera tunnel and starts streaming. -Auto (at Windows sign-in) waits as long as it takes.
param([switch]$Auto)
Add-Type @"
using System; using System.Runtime.InteropServices;
public class TaqatMon {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public struct DD { public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Name;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Str;
    public int Flags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Id;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Key; }
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool EnumDisplayDevices(string dev, uint i, ref DD d, uint f);
  public static string Primary() {
    for (uint a = 0; ; a++) { var d = new DD(); d.cb = Marshal.SizeOf(d);
      if (!EnumDisplayDevices(null, a, ref d, 0)) return "";
      if ((d.Flags & 4) == 0) continue;
      var m = new DD(); m.cb = Marshal.SizeOf(m);
      if (EnumDisplayDevices(d.Name, 0, ref m, 1)) return m.Id; return ""; } } }
"@
$exe = Join-Path $env:ProgramFiles 'obs-studio\bin\64bit\obs64.exe'
$file = Join-Path $env:APPDATA 'obs-studio\basic\scenes\TAQAT_Camera.json'
if (-not (Get-Process obs64 -ErrorAction SilentlyContinue) -and (Test-Path $file)) {
  $id = [TaqatMon]::Primary()
  if ($id) {
    $utf8 = New-Object Text.UTF8Encoding $false
    $t = [IO.File]::ReadAllText($file, $utf8)
    $new = [regex]::Replace($t, '"monitor_id"\s*:\s*"[^"]*"', { param($m) '"monitor_id": "' + $id.Replace('\', '\\') + '"' })
    if ($new -ne $t) { [IO.File]::WriteAllText($file, $new, $utf8) }
  }
}
if (Get-Process obs64 -ErrorAction SilentlyContinue) { return }
function TunnelUp { $c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', 19350); return $true } catch { return $false } finally { $c.Close() } }
$until = (Get-Date).AddSeconds(30)
while (-not ($up = TunnelUp) -and ($Auto -or (Get-Date) -lt $until)) { Start-Sleep -Seconds 3 }
$obsArgs = '--profile "TAQAT Camera" --collection "TAQAT Camera" --disable-shutdown-check'
# without the tunnel OBS would only show a "failed to connect" box: open it without starting then
if ($up) { $obsArgs += ' --startstreaming' }
Start-Process -FilePath $exe -WorkingDirectory (Split-Path $exe) -ArgumentList $obsArgs
'@
[IO.File]::WriteAllText($Launcher, $launch, (New-Object Text.UTF8Encoding $true))
. ([ScriptBlock]::Create([regex]::Match($launch, '(?s)Add-Type @".*?\n"@').Value))   # loads TaqatMon here too
# a fresh OBS asks to run its auto-configuration wizard: these settings make it unnecessary
if (-not (Test-Path (Join-Path $Obs 'user.ini')) -and -not (Test-Path (Join-Path $Obs 'global.ini'))) {
  foreach ($ini in 'user.ini', 'global.ini') { [IO.File]::WriteAllText((Join-Path $Obs $ini), "[General]`r`nFirstRun=true`r`n", $utf8) }
}
$cam = Get-PnpDevice -Class Camera, Image -Status OK -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FriendlyName
$mon = [TaqatMon]::Primary()
$sc = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('__OBS_SCENES__'))
$js = { param($s) $s.Replace('\', '\\').Replace('"', '\"') }
$sc = [regex]::Replace($sc, '"method"\s*:\s*0\s*,\s*"monitor"\s*:\s*0', ('"method": 1, "monitor_id": "' + (& $js $mon) + '"'))
if ($cam) { $sc = $sc.Replace('"video_device_id": ""', '"video_device_id": "' + (& $js $cam) + ':"') }
# a 720p-only camera shows nothing when asked for 1080p; OBS scales it into the 1080p canvas
if ($cam -match 'FaceTime|720') { $sc = $sc.Replace('"resolution": "1920x1080"', '"resolution": "1280x720"') }
$sf = Join-Path $Scenes 'TAQAT_Camera.json'
if (Test-Path $sf) { Copy-Item $sf (Join-Path $Back ('TAQAT_Camera.before-setup-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.json')) }
[IO.File]::WriteAllText($sf, $sc, $utf8)
if ($cam) { Done "scenes: camera = $cam, screen = main screen" } else { Done 'scenes written; no camera found: pick it later in the camera source Properties' }
$PsExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$ObsArgs = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $Launcher + '"'
Shortcut 'TAQAT OBS' $PsExe $ObsArgs $ObsExe 'OBS on the TAQAT profile' 7

Step 'Start by itself when Windows signs in'
try {
  $startup = [Environment]::GetFolderPath('Startup')
  [TaqatLnk]::Save((Join-Path $startup 'TAQAT Camera Tunnel.lnk'), $cmd, '', $Dir, '', 'TAQAT camera tunnel', 7)
  [TaqatLnk]::Save((Join-Path $startup 'TAQAT OBS.lnk'), $PsExe, ($ObsArgs + ' -Auto'), $Dir, $ObsExe, 'OBS streaming to TAQAT', 7)
  Done 'the tunnel and OBS start and stream by themselves'
} catch { Write-Host "   could not add them to the Startup folder: $($_.Exception.Message)" -ForegroundColor DarkYellow }

Write-Host ''
Write-Host 'Ready. The tunnel and OBS open now and start streaming by themselves, also after every restart.' -ForegroundColor Cyan
Write-Host '  Keep the tunnel window open (minimized is fine).'
Write-Host '     If the picture stutters (OBS shows dropped/skipped frames), close other heavy programs on this PC.'
Start-Process -FilePath $cmd -WorkingDirectory $Dir -WindowStyle Minimized
Start-Process -FilePath $PsExe -ArgumentList $ObsArgs -WindowStyle Hidden
