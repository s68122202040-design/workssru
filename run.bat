@echo off
title Node.js Server

cd /d "%~dp0"

if not exist "node_modules" (
    echo Installing dependencies...
    call npm install
)

echo.
echo Starting server.js...
node server.js

pause
