@echo off
setlocal EnableExtensions
chcp 65001 >nul
pushd "%~dp0\.."

docker info >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Docker Engine no esta iniciado.
  popd
  exit /b 1
)

echo Mostrando registros de Docker Compose (presione Ctrl+C para salir)...
echo.
docker compose logs -f --tail=150 %*
popd
exit /b 0
