@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0\.."

echo ============================================================================
echo  Iniciando Plataforma de Gestion Documental con Control de Versiones
echo ============================================================================
echo.

where docker >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Docker Desktop no esta instalado en este equipo.
  goto :fail
)

docker info >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Docker Engine no esta iniciado. Abra Docker Desktop y reintente.
  goto :fail
)

if not exist ".env" (
  echo [ERROR] No se encontro el archivo .env en la raiz del proyecto.
  echo         Ejecute primero "scripts\install.bat" para inicializar la configuracion.
  goto :fail
)

powershell -NoProfile -Command "$vars=@{}; Get-Content '.env' -Encoding UTF8 | ForEach-Object { if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { $vars[$matches[1]]=$matches[2].Trim() } }; $err=@(); if (-not $vars['JWT_SECRET'] -or $vars['JWT_SECRET'].Length -lt 32) { $err += 'JWT_SECRET invalido (minimo 32 caracteres).' }; if (-not $vars['DB_BOOTSTRAP_PASSWORD']) { $err += 'Falta DB_BOOTSTRAP_PASSWORD en .env.' }; if (-not $vars['DB_PASSWORD']) { $err += 'Falta DB_PASSWORD en .env.' }; if (-not $vars['DB_MIGRATION_PASSWORD']) { $err += 'Falta DB_MIGRATION_PASSWORD en .env.' }; if ($err.Count -gt 0) { $err | ForEach-Object { Write-Host ('[ERROR] ' + $_) }; exit 1 }"
if errorlevel 1 (
  echo [ERROR] El archivo .env esta incompleto. Ejecute "scripts\install.bat" o revise .env.
  goto :fail
)

echo [1/3] Construyendo imagenes y levantando servicios con Docker Compose...
docker compose up -d --build
if errorlevel 1 (
  echo.
  echo [ERROR] Fallo el inicio de los contenedores Docker.
  echo         Ejecute "scripts\logs.bat" para inspeccionar el detalle del error.
  goto :fail
)

echo.
echo [2/3] Esperando a que PostgreSQL, API Backend y Frontend esten listos...
powershell -NoProfile -Command "$deadline = (Get-Date).AddSeconds(150); while ((Get-Date) -lt $deadline) { $pgId = (docker compose ps -q postgres).Trim(); $beId = (docker compose ps -q backend).Trim(); $feId = (docker compose ps -q frontend).Trim(); if ($pgId -and $beId -and $feId) { $pg = (docker inspect -f '{{.State.Health.Status}}' $pgId 2>$null).Trim(); $be = (docker inspect -f '{{.State.Health.Status}}' $beId 2>$null).Trim(); $fe = (docker inspect -f '{{.State.Health.Status}}' $feId 2>$null).Trim(); $beState = (docker inspect -f '{{.State.Status}}' $beId 2>$null).Trim(); if ($beState -eq 'exited') { Write-Host '[ERROR] El servicio backend se detuvo inesperadamente.'; docker compose logs --tail=30 backend; exit 1 }; if ($pg -eq 'healthy' -and $be -eq 'healthy' -and $fe -eq 'healthy') { Write-Host '[OK] Todos los servicios estan saludables.'; exit 0 } }; Start-Sleep -Seconds 3 }; Write-Host '[ERROR] Tiempo de espera agotado esperando la salud de los servicios.'; docker compose ps; exit 1"
if errorlevel 1 (
  echo.
  echo Ejecute "scripts\logs.bat" para revisar los registros completos.
  goto :fail
)

for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
  if "%%A"=="FRONTEND_PORT" set "CFG_FE_PORT=%%B"
  if "%%A"=="BACKEND_PORT" set "CFG_BE_PORT=%%B"
  if "%%A"=="MAILPIT_UI_PORT" set "CFG_MAIL_PORT=%%B"
)
if not defined CFG_FE_PORT set "CFG_FE_PORT=3000"
if not defined CFG_BE_PORT set "CFG_BE_PORT=4000"
if not defined CFG_MAIL_PORT set "CFG_MAIL_PORT=8025"

echo.
echo [3/3] Plataforma lista para usar:
echo ----------------------------------------------------------------------------
echo  Aplicacion Web (Frontend): http://localhost:%CFG_FE_PORT%
echo  API REST:                  http://localhost:%CFG_BE_PORT%/api/v1
echo  Documentacion Swagger:     http://localhost:%CFG_BE_PORT%/api/docs
echo  Correo de pruebas Mailpit: http://localhost:%CFG_MAIL_PORT%
echo ----------------------------------------------------------------------------
echo  Cuentas iniciales (si la base se inicializo con SEED_PASSWORD):
echo    admin / editor / revisor / lector
echo.
echo  Para detener sin perder datos: scripts\stop.bat
echo  Para ver registros en vivo:    scripts\logs.bat
echo ============================================================================
popd
exit /b 0

:fail
popd
exit /b 1
