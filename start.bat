@echo off
rem Starts the Diplomatio server and opens the game in the browser. Close this window (or Ctrl+C) to stop.
rem On first start it installs Python (via winget) and the required packages if they are missing.
cd /d "%~dp0"

set "PY=python"
%PY% -c "import sys" >nul 2>&1 && goto :have_python
set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if exist "%PY%" goto :have_python

echo Python nicht gefunden - wird installiert ...
winget install --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements
if not exist "%PY%" (
    echo Python-Installation fehlgeschlagen. Bitte manuell von https://python.org installieren.
    pause
    exit /b 1
)

:have_python
"%PY%" -c "import fastapi, uvicorn" >nul 2>&1 && goto :run
echo Benoetigte Pakete werden installiert ...
"%PY%" -m pip install --disable-pip-version-check -q -r requirements.txt
if errorlevel 1 (
    echo Paket-Installation fehlgeschlagen.
    pause
    exit /b 1
)

:run
start "" /b cmd /c "timeout /t 2 >nul & start http://localhost:8000"
"%PY%" -m uvicorn server.app:app --host 0.0.0.0 --port 8000
pause
