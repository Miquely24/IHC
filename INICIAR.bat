@echo off
chcp 65001 >nul
title Otaku Gacha - Servidor
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  No se encontro Node.js en esta computadora.
  echo  Se abrira la pagina de descarga: instala la version LTS y luego vuelve a abrir INICIAR.bat
  echo.
  start "" https://nodejs.org/es/download
  pause
  exit /b
)

for /f "tokens=1 delims=v." %%a in ('node -v') do set NODEMAJOR=%%a
for /f "tokens=1,2 delims=v." %%a in ('node -v') do set NODEMAJOR=%%a& set NODEMINOR=%%b
if %NODEMAJOR% LSS 22 (
  echo.
  echo  Tu Node.js es muy antiguo. Necesitas la version 22.13 o superior.
  start "" https://nodejs.org/es/download
  pause
  exit /b
)

echo.
echo  ===============================================
echo    OTAKU GACHA - iniciando la tienda...
echo    No cierres esta ventana mientras la uses.
echo  ===============================================
echo.
start "" cmd /c "timeout /t 2 >nul & start http://localhost:3000"
node --no-warnings server.js
pause
