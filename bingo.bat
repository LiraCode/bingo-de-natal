@echo off
cd /d "%~dp0"
start "" /b uv run servidor.py 8765
timeout /t 1 >nul
start "" "http://127.0.0.1:8765/web/index.html?v=%RANDOM%%RANDOM%"
echo Feche esta janela para encerrar o servidor.
pause
