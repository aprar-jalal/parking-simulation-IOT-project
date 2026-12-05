@echo off
REM Starts the local Mosquitto broker for the Smart Parking simulation.
REM Run as Administrator (right-click > Run as administrator).
net stop mosquitto >nul 2>&1
"C:\Program Files\Mosquitto\mosquitto.exe" -c "%~dp0mosquitto-local.conf" -v
pause
