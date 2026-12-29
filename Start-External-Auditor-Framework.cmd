@echo off
setlocal
title External Auditor Framework
cd /d "%~dp0"

echo.
echo   External Auditor Framework - starting the app on this computer
echo   ------------------------------------------------------------

where node >nul 2>nul
if errorlevel 1 goto :no_node
set "NODE_MAJOR="
for /f "delims=" %%v in ('node -p "process.versions.node.split('.')[0]"') do set "NODE_MAJOR=%%v"
if "%NODE_MAJOR%"=="" goto :no_node
if %NODE_MAJOR% LSS 22 goto :old_node
if not exist "tools\startup.mjs" goto :incomplete

rem startup.mjs finds Python, checks the rest and explains anything that is missing.
node "tools\startup.mjs" --install "%~dp0." %*
set "RESULT=%ERRORLEVEL%"
if "%RESULT%"=="0" goto :done
echo   The app did not start. Nothing was changed or deleted.
echo.
pause
exit /b %RESULT%

:done
rem A check (--check) must not wait for a key press.
echo %* | findstr /i /c:"--check" >nul
if not errorlevel 1 exit /b 0
pause
exit /b 0

:no_node
echo.
echo   Node.js is not installed, or this computer can't find it.
echo.
echo   1. Download the LTS version from https://nodejs.org/
echo   2. Run it and keep the suggested choices.
echo   3. Start the app again.
echo.
pause
exit /b 2

:old_node
echo.
echo   Node.js %NODE_MAJOR% is too old. The app needs version 22 or newer.
echo   Download the LTS version from https://nodejs.org/ and start the app again.
echo.
pause
exit /b 2

:incomplete
echo.
echo   Some of the app's files are missing from %CD%
echo   If you opened this from inside the ZIP file, extract the whole ZIP first,
echo   then start the app from the extracted folder.
echo.
pause
exit /b 2
