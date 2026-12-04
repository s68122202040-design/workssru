<<<<<<< HEAD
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
=======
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
>>>>>>> 7bd32e33ce87628f8420e6d1ddc0412955edcb58
