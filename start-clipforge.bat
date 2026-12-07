@echo off
setlocal EnableExtensions
title ClipForge AI Launcher

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
set "BACKEND_DIR=%ROOT_DIR%\backend"
set "FRONTEND_DIR=%ROOT_DIR%\frontend"

echo ==========================================
echo   ClipForge AI - Starting App...
echo ==========================================
echo.

if not exist "%BACKEND_DIR%\app\main.py" (
    echo [ERROR] Backend not found at "%BACKEND_DIR%"
    pause
    exit /b 1
)
if not exist "%FRONTEND_DIR%\package.json" (
    echo [ERROR] Frontend not found at "%FRONTEND_DIR%"
    pause
    exit /b 1
)

:: Use virtual environment Python if present, otherwise system python
set "PYTHON_EXE=python"
if exist "%BACKEND_DIR%\.venv\Scripts\python.exe" set "PYTHON_EXE=%BACKEND_DIR%\.venv\Scripts\python.exe"
if exist "%BACKEND_DIR%\venv\Scripts\python.exe" set "PYTHON_EXE=%BACKEND_DIR%\venv\Scripts\python.exe"

:: Start Backend (port 8000) if not already listening
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if %errorlevel%==0 (
    echo [OK] Backend already running on http://127.0.0.1:8000
) else (
    echo [1/3] Starting Backend on http://127.0.0.1:8000 ...
    start "ClipForge Backend (Port 8000)" /D "%BACKEND_DIR%" cmd /k ""%PYTHON_EXE%" -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
)

:: Install frontend dependencies on first run if node_modules or next binary is missing
if not exist "%FRONTEND_DIR%\node_modules\.bin\next.cmd" (
    echo [INFO] Installing frontend packages for first-time setup...
    pushd "%FRONTEND_DIR%"
    call npm install
    popd
)

:: Start Frontend (port 3000) if not already listening
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if %errorlevel%==0 (
    echo [OK] Frontend already running on http://localhost:3000
) else (
    echo [2/3] Starting Frontend on http://localhost:3000 ...
    start "ClipForge Frontend (Port 3000)" /D "%FRONTEND_DIR%" cmd /k "npm run dev"
)

echo [3/3] Waiting for ClipForge AI to be ready...
powershell -NoProfile -Command ^
  "$deadline = (Get-Date).AddSeconds(45); " ^
  "while ((Get-Date) -lt $deadline) { " ^
  "  try { " ^
  "    $b = Invoke-WebRequest -Uri 'http://127.0.0.1:8000/health' -UseBasicParsing -TimeoutSec 2; " ^
  "    $f = Invoke-WebRequest -Uri 'http://localhost:3000' -UseBasicParsing -TimeoutSec 2; " ^
  "    if ($b.StatusCode -eq 200 -and $f.StatusCode -eq 200) { exit 0 } " ^
  "  } catch {} " ^
  "  Start-Sleep -Seconds 1 " ^
  "}; exit 1"

if %errorlevel%==0 (
    echo [READY] Opening http://localhost:3000 in your browser...
) else (
    echo [WARN] Servers are still warming up. Opening http://localhost:3000 ...
)

start "" chrome "http://localhost:3000" 2>nul
if errorlevel 1 start "" "http://localhost:3000"
echo.
echo Both servers are running in separate windows. Close those windows to stop them.
timeout /t 4 >nul
exit /b 0
