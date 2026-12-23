@echo off
setlocal
py -3.12 "%~dp0sync.py"
if errorlevel 1 (
  echo Update incomplete. See errors above.
  pause
  exit /b 1
)
start "" "%~dp0FinSeed-latest.html"
