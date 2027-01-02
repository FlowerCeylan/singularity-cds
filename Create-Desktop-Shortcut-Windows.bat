@echo off
setlocal
chcp 65001 >nul 2>nul

set "REPO_ROOT=%~dp0"
if "%REPO_ROOT:~-1%"=="\" set "REPO_ROOT=%REPO_ROOT:~0,-1%"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desktop = [Environment]::GetFolderPath('Desktop'); $lnk = $ws.CreateShortcut((Join-Path $desktop 'Singularity Turntable.lnk')); $lnk.TargetPath = Join-Path '%REPO_ROOT%' 'Launch-Windows.bat'; $lnk.WorkingDirectory = '%REPO_ROOT%'; $lnk.Description = 'Singularity Turntable - Audiophile 3D Vinyl Player'; $lnk.Save()"

if errorlevel 1 (
  echo [Error] Could not create desktop shortcut.
  pause
  exit /b 1
)

echo [OK] Created desktop shortcut: Singularity Turntable
echo      You can now double-click "Singularity Turntable" on your Desktop!
pause
endlocal
