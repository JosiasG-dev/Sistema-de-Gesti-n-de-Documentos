# 04. Plan y Reporte de Pruebas de Calidad

**Proyecto:** Plataforma web de gestión documental con control de versiones  
**Última ejecución registrada:** 2026-12-02

## Resultados verificados en esta revisión

Los siguientes resultados corresponden únicamente a los comandos ejecutados tras las correcciones y mejoras implementadas; no se declaran aprobadas pruebas que no se hayan ejecutado.

| Verificación | Resultado | Evidencia y límites |
|---|---|---|
| Suite completa del backend (`npm --prefix backend test`) | **48 aprobadas, 1 fallida (49 totales)** | Ejecutada en serie contra `document_management_test` con `STORAGE_DIR=./storage-test` y `BACKUPS_DIR=./backups-test`. Pasaron los 9 módulos funcionales (48/48 pruebas de autenticación, bitácora append-only, usuarios CRUD + último admin, permisos por carpeta/usuario + `can_download_history`, renombrado sin nueva versión/hash, versiones/restauración, bloqueos, papelera, diff/búsqueda/enlaces, OpenAPI/Swagger, y preferencia de tema por usuario). |
| Prueba de respaldo/restauración (`tests/backup.test.js`) | **Fallida en entorno local por incompatibilidad de versión cliente/servidor** | En este equipo Windows se encuentran instaladas las herramientas cliente de **PostgreSQL 18** (`C:\Program Files\PostgreSQL\18\bin`), mientras que el servidor en Docker ejecuta **PostgreSQL 16** (`postgres:16-alpine`). `pg_dump` v18 incluye `SET transaction_timeout = 0;` en el volcado y `pg_restore` falla contra PostgreSQL 16 con `ERROR: unrecognized configuration parameter "transaction_timeout"`. Como documenta el `README.md`, la prueba requiere herramientas cliente de **PostgreSQL 16**. |
| Compilación de producción del frontend | **Aprobada** | `npm --prefix frontend run build` completó sin errores con Vite 6.4.6 (2100 módulos transformados, `dist/index.html`, `dist/assets/*.css`, `dist/assets/*.js`). |
| Cobertura de `versionService.js` | **88.57% líneas (100% funciones)** | `npm --prefix backend run test:coverage:versions` (4/4 aprobadas; supera umbral de 71%). |
| Cobertura de `lockService.js` | **93.10% líneas (100% funciones)** | `npm --prefix backend run test:coverage:locks` (6/6 aprobadas; supera umbral de 71%). |
| Cobertura de `permissionService.js` | **85.89% líneas (80% funciones)** | `npm --prefix backend run test:coverage:permissions` (15/15 aprobadas; supera umbral de 71%). |
| Migraciones en base nueva y existente (`001` a `007`) | **Aprobadas** | Verificada la aplicación completa de `001`..`007` sobre una base PostgreSQL recién creada (`document_management_fresh_test`, luego eliminada) y de `007_permissions_and_user_theme.sql` sobre la base de desarrollo existente (`document_management`), manteniendo la separación de roles `document_runtime` / `document_migrator`. |
| Auditoría de dependencias de producción | **0 vulnerabilidades** | `npm --prefix backend audit --omit=dev` y `npm --prefix frontend audit --omit=dev` reportaron `found 0 vulnerabilities`. |
| Validación visual interactiva en navegador | **Pendiente de ejecución manual/E2E** | No hay suite automatizada de pruebas unitarias/E2E en `frontend/package.json`; se validó la compilación completa de React + TypeScript con Vite y las pruebas de API/permisos con Supertest. |

## Reproducir la suite

Las pruebas de integración requieren una base PostgreSQL dedicada cuyo nombre termine en `_test`. No use la base de desarrollo ni su directorio de almacenamiento:

```powershell
docker compose exec -T postgres psql -U document_app -d postgres -c "CREATE DATABASE document_management_test OWNER document_migrator;"
docker compose run --rm -e PGDATABASE=document_management_test db-roles
$env:DB_NAME = "document_management_test"
$env:STORAGE_DIR = "./storage-test"
$env:BACKUPS_DIR = "./backups-test"
npm --prefix backend test
Remove-Item Env:DB_NAME, Env:STORAGE_DIR, Env:BACKUPS_DIR
```

Para medir las metas de cobertura configuradas por servicio:

```powershell
$env:DB_NAME = "document_management_test"
$env:STORAGE_DIR = "./storage-test"
$env:BACKUPS_DIR = "./backups-test"
npm --prefix backend run test:coverage
Remove-Item Env:DB_NAME, Env:STORAGE_DIR, Env:BACKUPS_DIR
```

Para compilar el frontend para producción:

```powershell
npm --prefix frontend run build
```
