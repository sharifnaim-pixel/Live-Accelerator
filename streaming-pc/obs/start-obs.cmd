@echo off
rem Opens OBS for the TAQAT stream. First points the screen capture at this laptop's screen:
rem its Windows id can change between starts, and OBS then shows nothing in the share scenes.
tasklist /FI "IMAGENAME eq obs64.exe" | find /I "obs64.exe" >nul && (echo OBS is already open. & timeout /t 5 >nul & exit /b)
where node >nul 2>nul && node "%~dp0add-share-scenes.js"
start "" /D "%ProgramFiles%\obs-studio\bin\64bit" obs64.exe
