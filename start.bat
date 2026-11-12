@echo off
rem Dok-uments — one-click launcher for Windows.
setlocal
cd /d "%~dp0"

if not exist .venv (
  echo Creation de l'environnement Python...
  python -m venv .venv
  if errorlevel 1 goto :error
  .venv\Scripts\python -m pip install -r requirements.txt
  if errorlevel 1 goto :error
)

if not exist node_modules (
  echo Installation des dependances de l'interface...
  call npm install
  if errorlevel 1 goto :error
)

if not exist dist (
  echo Construction de l'interface...
  call npm run build
  if errorlevel 1 goto :error
)

echo.
echo Dok-uments demarre sur http://127.0.0.1:8787
start "" /b cmd /c "timeout /t 3 >nul & start "" http://127.0.0.1:8787"
.venv\Scripts\python -m uvicorn api.main:app --host 127.0.0.1 --port 8787
goto :eof

:error
echo.
echo Echec du demarrage. Lancez "npm run doctor" pour verifier les dependances.
pause
exit /b 1
