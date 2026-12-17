@echo off
title BatteryGuard Desktop Hub v1.3
cd /d "%~dp0"
if not exist node_modules\electron\dist\electron.exe (
  echo Installing Electron dependencies...
  call npm.cmd install
  node node_modules\electron\install.js
)
start "" "node_modules\electron\dist\electron.exe" .
