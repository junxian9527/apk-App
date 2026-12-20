@echo off
chcp 65001 >nul
title XingLian Studio - Port 3008
cd /d "%~dp0"

echo ================================================================
echo   星链智盒 Studio - 一键启动本地管理系统
echo   固定访问地址: http://localhost:3008
echo ================================================================
echo.

where node >nul 2>nul
if errorlevel 1 goto NO_NODE

netstat -ano | findstr ":3008 " | findstr "LISTENING" >nul 2>nul
if not errorlevel 1 goto ALREADY_RUNNING

if exist "node_modules\vite" goto START_SERVER

echo [首次运行] 正在自动安装本地依赖，请耐心等待 1~2 分钟...
echo.
call npm install --legacy-peer-deps
if errorlevel 1 goto INSTALL_FAILED
echo.
echo [完成] 依赖安装成功！
echo.

:START_SERVER
echo [启动中] 即将自动在浏览器打开 http://localhost:3008/
echo [提示] 使用期间请保持此黑框打开，不用时直接关闭窗口即可。
echo.
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3008/"
call npx vite --port 3008 --host 127.0.0.1 --bypass-lock
echo.
echo [已停止] 管理系统已关闭。
pause
exit /b 0

:ALREADY_RUNNING
echo [提示] 管理系统已经在运行，正在为你打开浏览器...
start "" "http://localhost:3008/"
timeout /t 2 >nul
exit /b 0

:NO_NODE
echo [错误] 未检测到 Node.js，请先安装 Node.js 长期支持版：
echo https://nodejs.org/
echo.
pause
exit /b 1

:INSTALL_FAILED
echo.
echo [安装失败] 请检查网络后重新双击本文件重试。
pause
exit /b 1
