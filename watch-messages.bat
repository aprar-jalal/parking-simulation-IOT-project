@echo off
REM Shows every Smart Parking message arriving at the local broker.
"C:\Program Files\Mosquitto\mosquitto_sub.exe" -h localhost -t "najah/parking/A/#" -v
pause
