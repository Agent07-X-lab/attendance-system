@echo off
title Smart Attendance System Launcher
echo Starting Smart Attendance System...

start "Smart Attendance Backend (Port 5000)" cmd /k "cd /d "%~dp0backend" && call venv\Scripts\activate.bat && python app.py"
start "Smart Attendance Frontend (Port 5174)" cmd /k "cd /d "%~dp0frontend" && npm run dev"

timeout /t 4 /nobreak >nul
start "" "http://localhost:5174"

