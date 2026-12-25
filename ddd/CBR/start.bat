@echo off
chcp 65001 >nul
pushd "%~dp0.." || exit /b 1
where node.exe >nul 2>&1 || goto missing
where npm.cmd >nul 2>&1 || goto missing
if not exist "node_modules\sax\lib\sax.js" (
    call npm.cmd ci --no-fund --no-audit
    if errorlevel 1 goto failed
)
node CBR\demo.js
if errorlevel 1 goto failed
popd
pause
exit /b 0

:missing
echo Установите Node.js 20 или новее вместе с npm.
:failed
popd
pause
exit /b 1
