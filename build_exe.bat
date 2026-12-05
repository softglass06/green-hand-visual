@echo off
chcp 65001 >nul
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Python not found. Please install Python and check "Add Python to PATH".
    pause
    exit /b 1
)

echo ============================================
echo  Building XiaoBai Visualization exe
echo ============================================

if not exist build_venv\Scripts\python.exe (
    echo [1/3] Creating virtual env...
    python -m venv build_venv
)

echo [2/3] Installing dependencies...
build_venv\Scripts\python.exe -m pip install -q flask requests beautifulsoup4 lxml openpyxl pyinstaller

echo [3/3] Building single-file exe...
build_venv\Scripts\python.exe -m PyInstaller --noconfirm --clean XiaoBaiViz.spec

if exist dist\XiaoBaiViz.exe (
    copy /y dist\XiaoBaiViz.exe "dist\小白可视化.exe" >nul
    echo.
    echo Done! The exe is at:
    echo   dist\小白可视化.exe
) else (
    echo.
    echo [ERROR] Build failed. See log above.
)

pause
