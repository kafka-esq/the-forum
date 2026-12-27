@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist "research\help-window.mjs" for %%I in ("%CD%") do if /i "%%~nxI"=="packaging" cd ..
if not exist "research\help-window.mjs" (
  echo Extract the whole portable folder before opening Help-Two-People.
  goto failed
)
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Helping two people needs Node.js 24 or newer. Install it from https://nodejs.org/ and reopen this file.
  goto failed
)
node.exe ".\research\help-window.mjs"
if errorlevel 1 goto failed
popd
exit /b 0
:failed
popd
pause
exit /b 1
