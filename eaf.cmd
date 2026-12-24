@echo off
setlocal
rem External Auditor Framework CLI shim. Same store, same engine, same rules as the web app.
rem Examples:  eaf doctor      eaf list      eaf show "Apex Widgets Ltd FY2026"
rem            eaf demo init   eaf workflow "Apex Widgets Ltd FY2026"
rem            eaf mcp         eaf sync
rem Exit codes: 0 ok, 1 usage, 2 validation refused, 3 revision conflict,
rem             4 locked (file/Excel), 5 not found, 6 refused by role, 7 engine failure.

if not exist "%~dp0tools\eaf-cli.mjs" (
  echo   The CLI is missing: %~dp0tools\eaf-cli.mjs
  echo   Restore it from the repository, then run this command again.
  exit /b 2
)

where node >nul 2>nul
if errorlevel 1 (
  echo   Node.js 22 or newer is required, and "node" was not found on PATH.
  exit /b 2
)

node "%~dp0tools\eaf-cli.mjs" %*
exit /b %ERRORLEVEL%
