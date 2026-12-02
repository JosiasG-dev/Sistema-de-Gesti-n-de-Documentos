@echo off
setlocal EnableExtensions
chcp 65001 >nul
pushd "%~dp0\.."

echo ============================================================================
echo  Restauracion del Sistema desde Respaldo (PostgreSQL 16 + Documentos)
echo ============================================================================
echo.

docker info >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Docker Engine no esta iniciado.
  goto :fail
)

set "PG_ID="
for /f "delims=" %%I in ('docker compose ps -q postgres 2^>nul') do set "PG_ID=%%I"
if not defined PG_ID (
  echo [ERROR] PostgreSQL no esta en ejecucion. Ejecute primero "scripts\start.bat".
  goto :fail
)

echo Consultando respaldos disponibles en el volumen persistente...
echo.
set "HAS_BACKUP=0"
set "NO_BACKUP_FOUND=0"
for /f "usebackq tokens=1-5 delims=|" %%A in (`docker compose run --rm -T --no-deps --entrypoint node backend src/db/backupCli.js list`) do (
  if "%%A"=="NO_BACKUPS" set "NO_BACKUP_FOUND=1"
  if "%%A"=="ROW" (
    set "HAS_BACKUP=1"
    echo   ID: %%B  ^|  %%C  ^(%%D^)  ^|  %%E
  )
)

if "%NO_BACKUP_FOUND%"=="1" (
  echo [INFO] No existen respaldos registrados todavia.
  echo        Genere uno primero con "scripts\backup.bat" o desde el Panel Admin.
  goto :fail
)

if "%HAS_BACKUP%"=="0" (
  echo [ERROR] No se pudieron listar los respaldos disponibles.
  goto :fail
)

echo.
set "TARGET_ID=%~1"
if not defined TARGET_ID (
  set /p "TARGET_ID=Ingrese el ID numerico del respaldo a restaurar: "
)
if not defined TARGET_ID (
  echo [CANCELADO] No se ingreso ningun ID.
  goto :fail
)

echo.
echo [ADVERTENCIA] Esta operacion sobrescribira la base de datos y los documentos
echo actuales con el contenido del respaldo ID %TARGET_ID%.
set "CONFIRM_WORD=%~2"
if not defined CONFIRM_WORD (
  set /p "CONFIRM_WORD=Escriba RESTAURAR para confirmar: "
)
if /i not "%CONFIRM_WORD%"=="RESTAURAR" (
  echo [CANCELADO] Restauracion cancelada por el usuario. No se modifico ningun dato.
  popd
  exit /b 0
)

echo.
echo [1/3] Deteniendo API backend para liberar conexiones activas de PostgreSQL...
docker compose stop backend >nul 2>&1

echo [2/3] Restaurando PostgreSQL 16 y binarios SHA-256 desde el respaldo %TARGET_ID%...
docker compose run --rm -T --no-deps --entrypoint node backend src/db/backupCli.js restore %TARGET_ID%
set "RESTORE_ERR=%ERRORLEVEL%"

echo [3/3] Reiniciando servicio backend...
docker compose start backend
if errorlevel 1 (
  echo [ERROR] No se pudo reiniciar el servicio backend tras la restauracion.
  goto :fail
)

if not "%RESTORE_ERR%"=="0" (
  echo [ERROR] La restauracion fallo. El sistema intento revertir al estado previo.
  echo         Revise "scripts\logs.bat" para mas detalle.
  goto :fail
)

echo.
echo [OK] Sistema restaurado exitosamente desde el respaldo ID %TARGET_ID%.
popd
exit /b 0

:fail
popd
exit /b 1
