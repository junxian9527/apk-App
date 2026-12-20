@echo off
chcp 65001 >nul
title 星链智盒本地管理系统 (端口 3008)
cd /d "%~dp0"

echo ================================================================
echo   星链智盒 Studio —— 一键启动本地管理系统
echo   专属固定端口: http://localhost:3008 （不占用你的 3000 端口）
echo ================================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装免费软件 Node.js (LTS)：
    echo https://nodejs.org/
    echo.
    pause
    exit /b 1
)

netstat -ano | findstr ":3008 " | findstr "LISTENING" >nul 2>nul
if not errorlevel 1 (
    echo [提示] 星链智盒管理系统已经在运行，正在为你打开浏览器...
    start "" "http://localhost:3008/"
    timeout /t 2 >nul
    exit /b 0
)

if not exist "node_modules\vite" (
    echo [首次运行] 正在自动安装本地运行依赖（只需安装一次，约 1~2 分钟）...
    echo.
    call npm install --legacy-peer-deps
    if errorlevel 1 (
        echo.
        echo [安装失败] 请检查网络连接后重新双击本文件重试。
        pause
        exit /b 1
    )
    echo.
    echo [完成] 依赖安装成功！
    echo.
)

echo [启动中] 即将自动在浏览器打开 http://localhost:3008/
echo [提示] 使用管理后台期间请保持本黑色窗口打开；不用时直接关掉本窗口即可。
echo.

start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3008/"
call npx vite --port 3008 --host 127.0.0.1 --bypass-lock

echo.
echo [已停止] 管理系统已关闭。
pause
