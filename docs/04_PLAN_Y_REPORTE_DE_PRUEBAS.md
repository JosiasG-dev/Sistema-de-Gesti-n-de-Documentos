# 04. Plan y Reporte de Pruebas de Calidad

**Proyecto:** Plataforma web de gestión documental con control de versiones  
**Última ejecución registrada:** 2026-12-02

## Resultados verificados en esta revisión

Los siguientes resultados corresponden únicamente a los comandos ejecutados tras las correcciones y mejoras implementadas; no se declaran aprobadas pruebas que no se hayan ejecutado.

| Verificación | Resultado | Evidencia y límites |
|---|---|---|
| Suite completa del backend en Docker (`docker compose --profile test run --rm --build backend-test`) | **55 aprobadas, 0 fallidas (55 totales, 11 suites)** | Ejecutada dentro del contenedor `backend-test` (`node:22-alpine` + `postgresql16-client`) contra `document_management_test` limpia. Incluye las 3 pruebas integrales nuevas de `auth_downloads_rbac.test.js` (límite por cuenta/recuperación/cambio de cuenta, revocación real en `revoked_tokens` y aislamiento de sesiones, descargas/previews en los 4 roles, herencia, revocación y `404` ante binario ausente) y `tests/backup.test.js` con PG16. |
| Suite completa del backend en host Windows (`npm --prefix backend test`) | **51 aprobadas, 1 fallida (52 totales, 10 suites)** | En Windows directo sin `pg_dump` v16 en `PATH`, falla únicamente `tests/backup.test.js` (`spawn pg_dump ENOENT`). Por ello el flujo recomendado en Windows usa `backend-test` o `scripts\backup.bat` / `scripts\restore.bat`. |
| Flujo integral Docker desde ZIP limpio (`scripts\install.bat`, `start.bat`, `stop.bat`, `backup.bat`, `restore.bat`) | **16/16 verificaciones aprobadas** | Probado en carpeta limpia extraída de ZIP (`gd_zip_e2e` en puertos aislados): generación de `.env` con secretos únicos, `postgres` healthcheck, `db-roles`, migraciones, seed inicial, acceso web/Nginx, login, carpeta, subida v1/descarga/v2, envío de correo en Mailpit, persistencia tras `stop.bat` (`docker compose down`) y respaldo/restauración real con reversión de v3 a v2. |
| Subida y descarga por streaming de 500 MB (`tests/performance_500mb.test.js`) | **Aprobada** | Archivo real de 500 MB (524,288,000 bytes) subido vía streaming multipart (`2682 ms` en host; `4578 ms` en contenedor Alpine) y descargado verificando tamaño exacto y hash SHA-256 (`1886 ms` host; `2430 ms` contenedor) con memoria RSS acotada. |
| Escala de 10,000 documentos, 100 usuarios y 30 sesiones concurrentes (`tests/performance_500mb.test.js`) | **Aprobada** | En carpeta con 10,000 documentos activos: listado (`GET /api/v1/files`) en `174 ms` (host) / `233 ms` (Docker) y búsqueda (`GET /api/v1/search`) en `99 ms` (host) / `60 ms` (Docker). Verificados `100` usuarios y `30` peticiones simultáneas (`227 ms` host / `335 ms` Docker). |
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
