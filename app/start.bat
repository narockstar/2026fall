@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules (
  echo 처음 실행이라 필요한 파일을 설치하고 있어요. 1~2분 걸려요...
  call npm install
)
if not exist .env copy .env.example .env >nul
set OPEN_BROWSER=1
node server.js
pause
