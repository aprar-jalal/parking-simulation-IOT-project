@echo off
rem Fills src\secrets.h with this laptop's Wi-Fi name + IP and opens the firewall for the broker.
rem Double-click it. Windows will ask for admin permission (needed for the firewall).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-real-wifi.ps1"
