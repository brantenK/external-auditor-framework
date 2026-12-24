@echo off
setlocal enabledelayedexpansion
title External Auditor Framework
cd /d "%~dp0"

echo.
echo   External Auditor Framework - starting the local app
echo   ------------------------------------------------------------
echo.

rem ---------------------------------------------------------------- Node
where node >nul 2>nul
if errorlevel 1 goto :no_node

for /f "delims=" %%v in ('node -e "process.stdout.write(String(process.versions.node.split('.')[0]))"') do set NODE_MAJOR=%%v
if "%NODE_MAJOR%"=="" goto :no_node
if %NODE_MAJOR% LSS 22 goto :old_node

rem ------------------------------------------------------ Python + openpyxl
set "PY_BIN="
if defined EAF_PYTHON (
  set "PY_BIN=%EAF_PYTHON%"
) else (
  where python3 >nul 2>nul
  if not errorlevel 1 (
    set "PY_BIN=python3"
  ) else (
    where python >nul 2>nul
    if not errorlevel 1 set "PY_BIN=python"
  )
)
if "%PY_BIN%"=="" goto :no_python

set PYVER=
for /f "delims=" %%v in ('%PY_BIN% -c "import sys;print(sys.version_info[0]*100+sys.version_info[1])" 2^>nul') do set PYVER=%%v
if "%PYVER%"=="" goto :no_python
if %PYVER% LSS 311 goto :old_python

%PY_BIN% -c "import openpyxl" >nul 2>nul
if errorlevel 1 goto :no_openpyxl

rem ------------------------------------------------------------- Pre-flight
if not exist "server.mjs" goto :no_server
if not exist "engine\audit_engine.py" goto :no_engine
if not exist "tools\startup.mjs" goto :no_helper

echo   Node %NODE_MAJOR%, Python (%PY_BIN%) ready, openpyxl ready.
echo.

node "tools\startup.mjs" --install "%~dp0." %*
set SERVER_EXIT=%ERRORLEVEL%
if "%SERVER_EXIT%"=="0" goto :done

echo.
echo   External Auditor Framework did not start (exit code %SERVER_EXIT%).
echo   The message above says why. Nothing was deleted and no engagement
echo   folder was changed.
echo.
pause
exit /b %SERVER_EXIT%

:done
rem A pre-flight check (--check) must not wait for a key press.
echo %* | findstr /i /c:"--check" >nul
if not errorlevel 1 exit /b 0
echo.
pause
exit /b 0

rem ---------------------------------------------------------------- Errors
:no_node
echo   Node.js 22 or newer is required, and "node" was not found on PATH.
echo   Install the LTS build from https://nodejs.org/ then run this script again.
echo.
pause
exit /b 2

:old_node
echo   Node.js 22 or newer is required. This computer has Node %NODE_MAJOR%.
echo   Install the current LTS build from https://nodejs.org/ then run again.
echo.
pause
exit /b 2

:no_python
echo   Python 3.11 or newer is required, and neither "python3" nor "python" was found on PATH.
echo   Install it from https://www.python.org/downloads/ (tick "Add python.exe
echo   to PATH"), then run:  python -m pip install -r requirements.txt
echo.
pause
exit /b 3

:old_python
echo   Python 3.11 or newer is required. This computer has Python %PYVER%,
echo   which is older than 3.11. The audit engine uses standard library
echo   features from Python 3.11 and later.
echo.
pause
exit /b 3

:no_openpyxl
echo   The Python package "openpyxl" is missing. External Auditor Framework uses it to read and
echo   write Excel working papers and allocation workbooks.
echo.
echo   Install it with:  %PY_BIN% -m pip install -r requirements.txt
echo   Then run this script again.
echo.
pause
exit /b 4

:no_server
echo   The server file is missing: %CD%\server.mjs
echo   Restore it from the repository, then run this script again.
echo.
pause
exit /b 2

:no_engine
echo   The audit engine is missing: %CD%\engine\audit_engine.py
echo   Restore the engine folder from the repository, then run this script again.
echo.
pause
exit /b 2

:no_helper
echo   The startup helper is missing: %CD%\tools\startup.mjs
echo   Restore it from the repository, then run this script again.
echo.
pause
exit /b 2
