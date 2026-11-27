@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Оборот — хаб
where python >nul 2>nul
if errorlevel 1 (
  echo Python не найден. Установите его с python.org, отметив «Add python.exe to PATH».
  pause
  exit /b
)
python -c "import aiohttp" 2>nul
if errorlevel 1 (
  echo Ставлю библиотеку aiohttp — один раз...
  python -m pip install aiohttp
)
python tools\hub_emulator.py --open --save partiya.json
pause
