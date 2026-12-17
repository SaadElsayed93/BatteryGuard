@echo off
title BatteryGuard Hub — Open Windows Firewall (LAN Only)
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting Administrator permission to open ports 47830 & 47831...
    powershell -NoProfile -Command "Start-Process '%~f0' -Verb RunAs"
    exit /b
)
echo Opening Windows Firewall for BatteryGuard Desktop Hub (Local Subnet Only)...
netsh advfirewall firewall delete rule name="BatteryGuard Hub TCP" >nul 2>&1
netsh advfirewall firewall delete rule name="BatteryGuard Hub UDP" >nul 2>&1
netsh advfirewall firewall add rule name="BatteryGuard Hub TCP" dir=in action=allow protocol=TCP localport=47830 profile=any remoteip=localsubnet
netsh advfirewall firewall add rule name="BatteryGuard Hub UDP" dir=in action=allow protocol=UDP localport=47831 profile=any remoteip=localsubnet
echo.
echo ============================================================
echo  DONE! Ports 47830 (TCP) and 47831 (UDP) are OPEN on LAN!
echo  Now open BatteryGuard on any phone on home Wi-Fi!
echo ============================================================
pause
