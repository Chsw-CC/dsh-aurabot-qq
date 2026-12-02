@echo off
setlocal
pushd "%~dp0" || exit /b 1
where.exe node >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.18 or newer, then reopen this launcher.
  pause
  popd
  exit /b 1
)
node scripts\dsh.mjs dev --desktop %*
set "result=%errorlevel%"
if not "%result%"=="0" pause
popd
exit /b %result%
