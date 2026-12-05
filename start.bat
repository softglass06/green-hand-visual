@echo off
chcp 65001 >nul
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Python not found. Please install Python and check "Add Python to PATH".
    pause
    exit /b 1
)

echo Starting XiaoBai Visualization backend...
echo Keep this window open, close it to stop the service.
echo.
python backend\app.py

if errorlevel 1 (
    echo.
    echo [ERROR] Failed to start. See the log above.
    pause
)
