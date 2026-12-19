@echo off
chcp 65001 >nul
setlocal
rem Keeps an SSH tunnel from this PC to the stream server so OBS can send the camera.
rem The server address comes from tunnel-config.cmd next to this file (copy it from tunnel-config.example.cmd).
cd /d "%~dp0"
if not exist tunnel-config.cmd (
  echo tunnel-config.cmd is missing: copy tunnel-config.example.cmd to tunnel-config.cmd and set the server.
  pause
  exit /b 1
)
call tunnel-config.cmd
if "%TAQAT_SERVER%"=="" (
  echo Set TAQAT_SERVER in tunnel-config.cmd
  pause
  exit /b 1
)
if "%TAQAT_LOCAL_PORT%"=="" set TAQAT_LOCAL_PORT=19350
title TAQAT - camera tunnel to %TAQAT_SERVER%
echo ==================================================
echo  TAQAT camera tunnel to %TAQAT_SERVER%
echo  Keep this window open while OBS sends the camera.
echo  OBS streams to rtmp://127.0.0.1:%TAQAT_LOCAL_PORT%  (key: cam)
echo  Close this window to stop.
echo ==================================================
:loop
echo [%time%] connecting...
ssh -N -o ExitOnForwardFailure=yes -o IdentitiesOnly=yes -o PreferredAuthentications=publickey -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o ConnectTimeout=15 %TAQAT_SSH_OPTS% -L %TAQAT_LOCAL_PORT%:127.0.0.1:1935 %TAQAT_SERVER%
echo [%time%] tunnel dropped, reconnecting in 3 seconds...
timeout /t 3 /nobreak >nul
goto loop
