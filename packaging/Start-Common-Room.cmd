@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist "peer.mjs" if exist "..\peer.mjs" cd ..
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Common Room needs Node.js 24 or newer. Install it from https://nodejs.org/ and reopen this file.
  pause
  exit /b 1
)
node.exe ".\peer.mjs" app
if errorlevel 1 pause
popd
