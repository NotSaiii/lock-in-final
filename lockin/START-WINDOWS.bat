@echo off
cd /d "%~dp0"
title Lock-In Tracker
if not exist .env copy .env.example .env >nul
if not exist node_modules (
  echo Installing, please wait...
  call npm install
  if errorlevel 1 (
    echo.
    echo INSTALL FAILED. Take a photo of this window and send it.
    pause
    exit /b 1
  )
)
echo.
echo Starting Lock-In Tracker. Look below for the address to open.
echo Keep this window open while you study.
node local.js
echo.
echo THE SERVER STOPPED. Take a photo of the message above and send it.
pause
