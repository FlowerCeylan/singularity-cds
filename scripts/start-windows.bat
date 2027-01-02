@echo off
setlocal
chcp 65001 >nul 2>nul

cd /d "%~dp0\.."

where node >nul 2>nul
if errorlevel 1 (
  echo [Error] Node.js not found. Please install Node.js 22.13+ first:
  echo         winget install OpenJS.NodeJS.LTS
  echo         (Or download LTS from https://nodejs.org/)
  echo.
  pause
  exit /b 1
)

node scripts\run.mjs %*
set EXIT_CODE=%errorlevel%
if not "%EXIT_CODE%"=="0" (
  echo.
  echo [Hint] If Desktop mode failed, try Browser mode: node scripts\run.mjs --web
  pause
  exit /b %EXIT_CODE%
)

endlocal
