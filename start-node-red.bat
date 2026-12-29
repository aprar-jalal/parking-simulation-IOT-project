@echo off
rem Start Node-RED with the flows kept in THIS project folder:
rem   flows.json = "Smart Parking" (dashboard + database) and "Website API"
rem Everything you Deploy is saved back into flows.json, so it goes to GitHub with the project.
cd /d "%~dp0"
node-red "%~dp0flows.json"
