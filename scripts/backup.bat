@echo off
setlocal EnableExtensions
chcp 65001 >nul
pushd "%~dp0\.."

echo ============================================================================
echo  Respaldo Sincronizado (PostgreSQL 16 + Documentos SHA-256)
echo ============================================================================
echo.

docker info >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Docker Engine no esta iniciado.
  goto :fail
)

set "BE_ID="
for /f "delims=" %%I in ('docker compose ps -q backend 2^>nul') do set "BE_ID=%%I"
if not defined BE_ID (
  echo [ERROR] El servicio backend no esta en ejecucion. Ejecute primero "scripts\start.bat".
  goto :fail
)

echo Generando respaldo dentro del contenedor backend...
set "BACKUP_FILE="
set "BACKUP_ID="
set "BACKUP_SIZE="
for /f "usebackq tokens=1,* delims==" %%A in (`docker compose exec -T backend node src/db/backupCli.js create`) do (
  if "%%A"=="BACKUP_ID" set "BACKUP_ID=%%B"
  if "%%A"=="BACKUP_FILE" set "BACKUP_FILE=%%B"
  if "%%A"=="BACKUP_SIZE" set "BACKUP_SIZE=%%B"
)

if not defined BACKUP_FILE (
  echo [ERROR] Fallo la generacion del respaldo en el backend.
  echo         Ejecute "scripts\logs.bat backend" para revisar el detalle.
  goto :fail
)

if not exist "backups" mkdir "backups" >nul 2>&1
docker compose cp "backend:/app/backups/%BACKUP_FILE%" "backups\%BACKUP_FILE%" >nul 2>&1
if errorlevel 1 (
  echo [OK] Respaldo ID %BACKUP_ID% guardado en el volumen persistente de Docker ^(/app/backups/%BACKUP_FILE%^).
  echo [AVISO] No se pudo copiar una copia adicional a la carpeta local backups\.
) else (
  echo [OK] Respaldo ID %BACKUP_ID% completado correctamente ^(%BACKUP_SIZE% bytes^):
  echo      - Volumen persistente Docker: /app/backups/%BACKUP_FILE%
  echo      - Copia exportada en Windows:  backups\%BACKUP_FILE%
)

popd
exit /b 0

:fail
popd
exit /b 1
