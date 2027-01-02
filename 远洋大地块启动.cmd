@echo off
chcp 65001 >nul
cd /d "%~dp0"
python -X utf8 "工具脚本\start_ocean.py"
if errorlevel 1 pause
