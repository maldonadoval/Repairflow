@echo off
setlocal
cd /d "%~dp0"

echo ============================================
echo   RepairFlow 1.0 - Servidor local
echo ============================================
echo.
echo Iniciando en: http://127.0.0.1:8765
echo Para detenerlo, cierra esta ventana o presiona Ctrl+C.
echo.

where python >nul 2>nul
if errorlevel 1 (
    echo ERROR: Python no esta instalado o no esta en el PATH.
    echo Instala Python desde https://www.python.org/downloads/
    echo.
    pause
    exit /b 1
)

start "" cmd /c "timeout /t 2 >nul & start http://127.0.0.1:8765/"
python -m http.server 8765 --bind 127.0.0.1
