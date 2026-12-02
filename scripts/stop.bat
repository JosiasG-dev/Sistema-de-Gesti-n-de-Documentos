@echo off
setlocal EnableExtensions
chcp 65001 >nul
pushd "%~dp0\.."

echo ============================================================================
echo  Deteniendo Plataforma de Gestion Documental
echo ============================================================================
echo.

docker info >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Docker Engine no esta iniciado.
  popd
  exit /b 1
)

docker compose down
if errorlevel 1 (
  echo [ERROR] No se pudieron detener los servicios correctamente.
  popd
  exit /b 1
)

echo.
echo [OK] Servicios detenidos.
echo      Sus documentos, usuarios, versiones y respaldos permanecen intactos
echo      en los volumenes persistentes de Docker.
echo      (PRECAUCION: nunca ejecute "docker compose down -v" salvo que desee
echo       borrar permanentemente toda la base de datos y documentos.)
popd
exit /b 0
