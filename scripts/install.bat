@echo off
setlocal EnableExtensions
chcp 65001 >nul
pushd "%~dp0\.."

echo ============================================================================
echo  Instalador - Plataforma de Gestion Documental con Control de Versiones
echo ============================================================================
echo.

where docker >nul 2>&1
if errorlevel 1 (
  echo [ERROR] No se encontro Docker Desktop en este equipo.
  echo         Descarguelo e instalelo desde https://www.docker.com/products/docker-desktop/
  goto :fail
)

docker compose version >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Docker Compose v2 no esta disponible. Actualice Docker Desktop.
  goto :fail
)

docker info >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Docker Desktop esta instalado, pero Docker Engine no esta iniciado.
  echo         Abra Docker Desktop, espere a que indique "Engine running" y reintente.
  goto :fail
)

echo [OK] Docker Desktop y Docker Compose estan funcionando.
echo.

for %%F in (
  "docker-compose.yml"
  ".env.example"
  "backend\Dockerfile"
  "backend\docker-entrypoint.sh"
  "backend\src\db\setup-roles.sql"
  "frontend\Dockerfile"
  "frontend\nginx.conf"
) do (
  if not exist "%%~F" (
    echo [ERROR] Falta el archivo requerido: %%~F
    echo         Extraiga el ZIP completo sin omitir carpetas ni archivos.
    goto :fail
  )
)
echo [OK] Todos los archivos de configuracion del proyecto estan presentes.
echo.

if exist ".env" (
  echo [INFO] Ya existe un archivo .env. No se sobrescribira su configuracion actual.
  goto :validate_env
)

copy /Y ".env.example" ".env" >nul
if errorlevel 1 (
  echo [ERROR] No se pudo copiar .env.example a .env.
  goto :fail
)
echo [OK] Archivo .env creado a partir de .env.example.
echo.

if /i "%INSTALL_AUTO_GENERATE%"=="1" goto :generate_secrets
set "USER_SEED_PASS="

echo Configuracion inicial de credenciales:
echo  - Los secretos tecnicos (JWT_SECRET y contrasenas internas de PostgreSQL 16^)
echo    se generaran automaticamente de forma criptografica y distinta por rol.
echo  - Solo necesita definir la contrasena inicial para los usuarios de la app
echo    (admin, editor, revisor, lector^). Minimo 12 caracteres.
echo.
:ask_seed_pass
set /p "USER_SEED_PASS=Escriba la contrasena inicial (o presione ENTER para generarla automaticamente): "
if not defined USER_SEED_PASS goto :generate_secrets

powershell -NoProfile -Command "if ($env:USER_SEED_PASS.Length -lt 12) { exit 1 }"
if errorlevel 1 (
  echo [AVISO] La contrasena debe tener al menos 12 caracteres. Intente de nuevo.
  set "USER_SEED_PASS="
  goto :ask_seed_pass
)

:generate_secrets
powershell -NoProfile -Command "$rng=[System.Security.Cryptography.RandomNumberGenerator]::Create(); function Hex([int]$n){$b=New-Object byte[] $n; $rng.GetBytes($b); ($b|ForEach-Object{$_.ToString('x2')}) -join ''}; $seed=$env:USER_SEED_PASS; $generated=$false; if([string]::IsNullOrEmpty($seed)){ $seed=(Hex 9); $generated=$true }; $map=@{'JWT_SECRET'=(Hex 32);'DB_BOOTSTRAP_PASSWORD'=(Hex 16);'DB_PASSWORD'=(Hex 16);'DB_MIGRATION_PASSWORD'=(Hex 16);'SEED_PASSWORD'=$seed}; $lines=[System.IO.File]::ReadAllLines((Resolve-Path '.env'),[System.Text.UTF8Encoding]::new($false)); $out=foreach($line in $lines){ $replaced=$false; foreach($k in $map.Keys){ if($line -match ('^'+[regex]::Escape($k)+'=')){ $k+'='+$map[$k]; $replaced=$true; break } }; if(-not $replaced){ $line } }; [System.IO.File]::WriteAllLines((Resolve-Path '.env'),$out,[System.Text.UTF8Encoding]::new($false)); Write-Host ''; Write-Host '[OK] Credenciales seguras configuradas en .env:'; Write-Host '     - JWT_SECRET generado (64 caracteres hexadecimales).'; Write-Host '     - DB_BOOTSTRAP_PASSWORD, DB_PASSWORD y DB_MIGRATION_PASSWORD unicos por rol.'; if($generated){ Write-Host ('     - Contrasena inicial autogenerada para admin/editor/revisor/lector: ' + $seed); Write-Host '       (Guarde esta contrasena ahora; puede consultarla luego en .env -> SEED_PASSWORD)' } else { Write-Host '     - Contrasena inicial SEED_PASSWORD guardada para admin/editor/revisor/lector.' }"
if errorlevel 1 (
  echo [ERROR] No se pudieron guardar las credenciales generadas en .env.
  goto :fail
)
echo.

:validate_env
powershell -NoProfile -Command "$vars=@{}; Get-Content '.env' -Encoding UTF8 | ForEach-Object { if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { $vars[$matches[1]]=$matches[2].Trim() } }; $err=@(); if (-not $vars['JWT_SECRET'] -or $vars['JWT_SECRET'].Length -lt 32) { $err += 'JWT_SECRET debe tener al menos 32 caracteres.' }; if (-not $vars['DB_BOOTSTRAP_PASSWORD']) { $err += 'Falta DB_BOOTSTRAP_PASSWORD.' }; if (-not $vars['DB_PASSWORD']) { $err += 'Falta DB_PASSWORD.' }; if (-not $vars['DB_MIGRATION_PASSWORD']) { $err += 'Falta DB_MIGRATION_PASSWORD.' }; if ($vars['DB_USER'] -eq $vars['DB_MIGRATION_USER'] -or $vars['DB_USER'] -eq $vars['DB_BOOTSTRAP_USER'] -or $vars['DB_MIGRATION_USER'] -eq $vars['DB_BOOTSTRAP_USER']) { $err += 'Los usuarios de PostgreSQL (bootstrap, runtime, migrator) deben ser distintos.' }; if ($vars['AUTO_SEED_ON_EMPTY'] -eq 'true' -and $vars['SEED_PASSWORD'] -and $vars['SEED_PASSWORD'].Length -lt 12) { $err += 'SEED_PASSWORD debe tener al menos 12 caracteres.' }; if ($err.Count -gt 0) { $err | ForEach-Object { Write-Host ('[ERROR] ' + $_) }; exit 1 }"
if errorlevel 1 (
  echo.
  echo Revise su archivo .env e intente ejecutar scripts\install.bat nuevamente.
  goto :fail
)

echo [OK] Configuracion validada correctamente.
echo.
echo Siguiente paso: ejecute "scripts\start.bat" para construir e iniciar el sistema.
popd
exit /b 0

:fail
popd
exit /b 1
