# 04. Plan y Reporte de Pruebas de Calidad

**Proyecto:** Plataforma web de gestión documental con control de versiones  
**Última ejecución registrada:** 2026-12-02

## Resultados verificados en esta revisión

Los siguientes resultados corresponden únicamente a los comandos ejecutados tras las correcciones y mejoras implementadas; no se declaran aprobadas pruebas que no se hayan ejecutado.

| Verificación | Resultado | Evidencia y límites |
|---|---|---|
| Suite completa del backend (`npm --prefix backend test`) | **51 aprobadas, 1 fallida (52 totales, 10 suites)** | Ejecutada en serie contra `document_management_test` con `STORAGE_DIR=./storage-test` y `BACKUPS_DIR=./backups-test`. Pasaron todos los módulos funcionales, seguridad, OpenAPI/Swagger, roles/permisos/bitácora/tema y la nueva suite de escala/streaming (`tests/performance_500mb.test.js`). |
| Subida y descarga por streaming de 500 MB (`tests/performance_500mb.test.js`) | **Aprobada** | Archivo real de 500 MB (524,288,000 bytes) subido vía streaming multipart (`2682 ms`) y descargado verificando tamaño exacto y hash SHA-256 (`1886 ms`); uso de memoria RSS acotado (`123 MB` → `153 MB`, +30 MB delta). Extracción de texto acotada a 2 MB en texto plano y 50 MB en PDF para evitar saturación de heap. |
| Escala de 10,000 documentos, 100 usuarios y 30 sesiones concurrentes (`tests/performance_500mb.test.js`) | **Aprobada** | En carpeta con 10,000 documentos activos: listado (`GET /api/v1/files`) completado en **`174 ms`** (meta `< 2000 ms`) y búsqueda (`GET /api/v1/search`) en **`99 ms`** (`pgDuration=85 ms`, meta `< 1000 ms`). Verificados `100` usuarios registrados en PostgreSQL y `30` peticiones autenticadas simultáneas en **`227 ms`** (`30/30` HTTP 200). |
| Prueba de respaldo/restauración (`tests/backup.test.js`) | **Fallida en este entorno Windows** | En este equipo Windows no hay `pg_dump` en el `PATH` (`spawn pg_dump ENOENT`), y las herramientas cliente instaladas en disco corresponden a **PostgreSQL 18** (`C:\Program Files\PostgreSQL\18\bin`), mientras que el servidor en Docker ejecuta **PostgreSQL 16** (`postgres:16-alpine`). `pg_dump` v18 emite `SET transaction_timeout = 0;`, rechazado por `pg_restore` de PostgreSQL 16. La ejecución en Linux/Docker con el `node_modules` compilado para Windows tampoco procede por binarios nativos de `@napi-rs/canvas`. Como documenta el `README.md`, requiere herramientas cliente de **PostgreSQL 16** en el host. |
| Compilación de producción del frontend | **Aprobada** | `npm --prefix frontend run build` completó sin errores con Vite 6.4.6 (2100 módulos transformados, `dist/index.html`, `dist/assets/*.css`, `dist/assets/*.js`, en `2.90 s`). |
| Cobertura de `versionService.js` | **88.57% líneas (100% funciones)** | `npm --prefix backend run test:coverage:versions` (4/4 aprobadas; supera umbral de 71%). |
| Cobertura de `lockService.js` | **93.10% líneas (100% funciones)** | `npm --prefix backend run test:coverage:locks` (6/6 aprobadas; supera umbral de 71%). |
| Cobertura de `permissionService.js` | **85.89% líneas (80% funciones)** | `npm --prefix backend run test:coverage:permissions` (15/15 aprobadas; supera umbral de 71%). |
| Migraciones en base nueva y existente (`001` a `007`) | **Aprobadas** | Verificada la aplicación completa de `001`..`007` sobre una base PostgreSQL recién creada (`document_management_fresh_test`, luego eliminada) y de `007_permissions_and_user_theme.sql` sobre la base de desarrollo existente (`document_management`), manteniendo la separación de roles `document_runtime` / `document_migrator`. |
| Auditoría de dependencias de producción | **0 vulnerabilidades** | `npm --prefix backend audit --omit=dev` y `npm --prefix frontend audit --omit=dev` reportaron `found 0 vulnerabilities`. |
| Validación visual interactiva en navegador | **Pendiente de ejecución manual/E2E** | No hay suite automatizada de pruebas unitarias/E2E en `frontend/package.json`; se validó la compilación completa de React + TypeScript con Vite y las pruebas de API/permisos con Supertest/fetch. |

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
