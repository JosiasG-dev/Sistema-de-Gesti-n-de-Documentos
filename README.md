# Plataforma web de gestión documental con control de versiones

Aplicación web para administrar carpetas y documentos, conservar su historial de versiones inmutables y controlar el acceso por usuario y rol. Los metadatos se guardan en PostgreSQL 16 y los archivos físicos se almacenan direccionados por SHA-256 en volúmenes persistentes.

## Funcionalidades principales

- Inicio de sesión con roles de administración, edición, revisión y consulta (`admin`, `editor`, `reviewer`, `reader`).
- Organización de documentos en carpetas jerárquicas (crear, renombrar, mover y enviar a papelera), traslado de archivos y permisos granulares heredados.
- Subidas en streaming (hasta 500 MB), bloqueo exclusivo de edición e historial inmutable de versiones.
- Comentarios, menciones, etiquetas, revisiones opcionales y notificaciones en aplicación y correo (Mailpit).
- Búsqueda por metadatos y texto extraído, vistas previas autenticadas y enlaces compartidos con expiración.
- Panel administrativo completo (usuarios, permisos por carpeta/usuario, bitácora append-only paginada, respaldos y configuración) y selector persistente de tema claro/oscuro por usuario.
- API REST documentada con OpenAPI 3.0 / Swagger UI.

## Tecnologías

| Componente | Tecnología |
|---|---|
| Interfaz web | React 19, TypeScript, Vite y Nginx |
| API | Node.js 22+, Express y JavaScript ES modules |
| Datos relacionales | PostgreSQL 16, `pg` y migraciones SQL versionadas (`001`–`007`) |
| Archivos y respaldos | Volúmenes persistentes Docker, SHA-256, streams, `pg_dump`/`pg_restore` (PG 16) |
| Seguridad | JWT, `bcryptjs`, Helmet CSP, CORS, rate limit y 3 roles PostgreSQL separados |
| Correo de pruebas | Mailpit y Nodemailer |
| Pruebas | Node.js test runner y Supertest |

---

## Requisitos mínimos

### Para usuarios normales (ejecución 100 % en Docker)
- Windows 10/11 (64 bits), mínimo 4 GB de RAM recomendados (8 GB óptimo).
- **Docker Desktop** con Docker Compose v2 habilitado (único software externo necesario). No requiere instalar Node.js, npm, PostgreSQL, Git ni editores.

### Adicional para desarrolladores (ejecución fuera de contenedores)
- Node.js 20 o posterior (incluye `npm` / `npm.cmd`).
- Docker Desktop para PostgreSQL 16 y Mailpit (o herramientas cliente de PostgreSQL 16 si ejecuta pruebas de respaldo directo en el host).

---

## A. Instalación para usuarios normales (solo Docker Desktop + archivo ZIP)

1. **Instale Docker Desktop** en Windows desde [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/) y ábralo hasta que indique **Engine running**.
2. **Extraiga el archivo ZIP** completo del proyecto en una carpeta (por ejemplo `C:\Proyectos\GestionDocumental`).
3. **Ejecute el instalador inicial:** haga doble clic (o ejecute desde PowerShell/CMD) en `scripts\install.bat`.
   - Comprueba que Docker Desktop y Docker Engine estén activos.
   - Si no existe `.env`, lo crea desde `.env.example` sin sobrescribir configuraciones previas.
   - Genera automáticamente secretos criptográficos distintos para `JWT_SECRET`, `DB_BOOTSTRAP_PASSWORD`, `DB_PASSWORD` y `DB_MIGRATION_PASSWORD`.
   - Solicita (o autogenera si presiona `ENTER`) la contraseña inicial `SEED_PASSWORD` (mínimo 12 caracteres) para los usuarios iniciales.
4. **Inicie toda la plataforma:** ejecute `scripts\start.bat`.
   - Construye las imágenes de backend y frontend cuando sea necesario.
   - Inicia `postgres` (PostgreSQL 16), ejecuta `db-roles` (roles separados `document_admin`, `document_runtime`, `document_migrator`), aplica migraciones automáticamente, crea los usuarios iniciales solo si la base está vacía, e inicia `mailpit`, `backend` y `frontend`.
5. **Abra su navegador** en **`http://localhost:3000`**.
6. **Inicie sesión** ingresando manualmente usuario y contraseña en el formulario formal (no existen accesos directos de demostración en pantalla). Las cuentas iniciales creadas con `SEED_PASSWORD` (visible en `.env`) son:
   - `admin` (Administrador)
   - `editor` (Editor)
   - `revisor` (Revisor)
   - `lector` (Lector)

### Autenticación, sesiones y protección contra fuerza bruta
- El inicio de sesión limita los intentos **fallidos** por cuenta e IP (`5` intentos fallidos por defecto en 15 minutos, `LOGIN_MAX_ATTEMPTS`), con un techo general por IP (`30` intentos fallidos, `LOGIN_IP_MAX_ATTEMPTS`). Los inicios exitosos no consumen cuota y restablecen el contador de la cuenta, por lo que cambiar entre usuarios en la misma computadora no genera bloqueos injustificados.
- El cierre de sesión (`POST /api/v1/auth/logout`) revoca el identificador `jti` del JWT en PostgreSQL (`revoked_tokens`) y limpia el estado local de la interfaz antes de iniciar una nueva sesión.
- Los permisos por carpeta (`read`, `write`, `admin`) habilitan la consulta, vista previa (PDF, imágenes y texto plano) y descarga para cualquier rol autorizado (`Administrador`, `Editor`, `Revisor` y `Lector`). Si una carpeta tiene permisos explícitos asignados, únicamente las cuentas o roles autorizados (y el propietario o administrador) tienen acceso.

### Direcciones del sistema

| Servicio | Dirección |
|---|---|
| Aplicación Web (Frontend) | `http://localhost:3000` |
| API REST v1 | `http://localhost:4000/api/v1` (también accesible vía `/api/v1` desde el puerto `3000`) |
| Documentación Swagger UI | `http://localhost:4000/api/docs` (y `http://localhost:3000/api/docs`) |
| Especificación OpenAPI JSON | `http://localhost:4000/api/v1/swagger.json` |
| Bandeja de correos Mailpit | `http://localhost:8025` |

---

## Operación diaria, respaldos y conservación de datos

### Detener y reiniciar sin perder datos
- Para **detener** el sistema conservando base de datos, archivos y respaldos: ejecute `scripts\stop.bat` (ejecuta `docker compose down`).
- Para **volver a iniciar**: ejecute `scripts\start.bat`.
- Para **consultar registros (logs)** en vivo: ejecute `scripts\logs.bat` (o `scripts\logs.bat backend` para un servicio específico).

### Persistencia de información
Los datos se conservan en cuatro volúmenes persistentes administrados por Docker (`postgres_data`, `storage_data`, `storage_tmp_data`, `backups_data`). Ni `scripts\stop.bat` (`docker compose down`) ni reiniciar Windows eliminan estos volúmenes.

> **ADVERTENCIA:** El comando `docker compose down -v` **elimina todos los volúmenes administrados** y destruye permanentemente la base de datos, documentos, historial de versiones y respaldos almacenados dentro de Docker. No lo ejecute salvo que desee borrar por completo la instalación.

### Respaldo y restauración
- **Crear respaldo sincronizado:** Ejecute `scripts\backup.bat` (o desde el panel web en **Administración → Respaldos y Restauración**). Genera un archivo `.zip` dentro del volumen `backups_data` (`/app/backups`) con `database.dump` (PostgreSQL 16), todos los binarios SHA-256 referenciados y `manifest.json`, y exporta además una copia local en la carpeta `backups\`.
- **Restaurar un respaldo existente:** Ejecute `scripts\restore.bat`. El script lista los respaldos disponibles, solicita el ID numérico y exige escribir `RESTAURAR` para confirmar. Detiene temporalmente el servidor API para evitar bloqueos de conexiones activas en PostgreSQL, ejecuta `BackupService.restoreBackup` con `pg_restore` (PostgreSQL 16) e integra los binarios verificados antes de reiniciar la API.

### Actualizar el proyecto sin perder información
1. Detenga los servicios con `scripts\stop.bat` (nunca use `-v`).
2. Reemplace o actualice los archivos del código fuente conservando su archivo `.env`.
3. Ejecute `scripts\start.bat`. Compose reconstruirá las imágenes y aplicará únicamente las migraciones SQL nuevas sin tocar usuarios ni documentos existentes.

### Cambiar contraseñas
- **Usuarios de la aplicación:** Inicie sesión como `admin`, vaya a **Administración → Usuarios y Roles**, haga clic en **Editar** sobre el usuario y defina una nueva contraseña segura (mínimo 8 caracteres).
- **Roles internos de PostgreSQL:** Actualice `DB_PASSWORD` o `DB_MIGRATION_PASSWORD` en `.env` y ejecute `docker compose run --rm db-roles` seguido de `scripts\start.bat`.

---

## B. Instalación y flujo para desarrolladores

### 1. Ejecutar backend y frontend manualmente (sin contenedores de aplicación)
Si PowerShell bloquea `npm.ps1` por `ExecutionPolicy`, use `npm.cmd` en lugar de `npm`.

1. Configure `.env` en la raíz (puede usar `scripts\install.bat`) y copie `backend\.env.example` a `backend\.env` con las mismas credenciales de `DB_USER`, `DB_PASSWORD`, `DB_MIGRATION_USER`, `DB_MIGRATION_PASSWORD` y `JWT_SECRET` (sin copiar `DB_BOOTSTRAP_PASSWORD`).
2. Levante únicamente infraestructura de datos y correo:
   ```powershell
   docker compose up -d postgres mailpit
   docker compose run --rm db-roles
   ```
3. Instale dependencias, ejecute el seed (solo en base vacía) e inicie ambos servidores:
   ```powershell
   npm.cmd ci --prefix backend
   npm.cmd ci --prefix frontend
   $env:SEED_PASSWORD = Read-Host "Contraseña inicial (>=12 caracteres)"
   npm.cmd --prefix backend run seed
   npm.cmd --prefix backend run dev
   ```
   En otra terminal:
   ```powershell
   npm.cmd --prefix frontend run dev
   ```

### 2. Migraciones de base de datos
Las migraciones SQL versionadas (`backend/src/db/migrations/001` a `007`) se aplican automáticamente al arrancar el backend mediante la cuenta migradora (`document_migrator`). El proceso de arranque restringe la cuenta runtime (`document_runtime`) a DML en tablas de negocio y únicamente `SELECT, INSERT` sobre `audit_logs`.

### 3. Pruebas automatizadas y cobertura
Las pruebas requieren una base PostgreSQL dedicada cuyo nombre termine en `_test`:

```powershell
docker compose exec -T postgres psql -U document_admin -d postgres -c "CREATE DATABASE document_management_test OWNER document_migrator;"
docker compose run --rm -e PGDATABASE=document_management_test db-roles
```

**Opción recomendada (incluye `pg_dump`/`pg_restore` PostgreSQL 16 dentro de Docker, sin instalar herramientas en Windows):**
```powershell
docker compose --profile test run --rm --build backend-test
```

**Opción local directa en Windows:**
```powershell
$env:DB_NAME = "document_management_test"
$env:STORAGE_DIR = "./storage-test"
$env:BACKUPS_DIR = "./backups-test"
npm.cmd --prefix backend test
npm.cmd --prefix backend run test:coverage
Remove-Item Env:DB_NAME, Env:STORAGE_DIR, Env:BACKUPS_DIR
```

Compilación de frontend:
```powershell
npm.cmd --prefix frontend run build
```

---

## Solución de errores comunes

- **`Docker Engine no está iniciado`:** Abra Docker Desktop y espere a que el indicador inferior esté en verde antes de ejecutar `scripts\install.bat` o `scripts\start.bat`.
- **Error de puerto ocupado (`3000`, `4000`, `5432` o `8025`):** Cambie `FRONTEND_PORT`, `BACKEND_PORT`, `DB_PORT` o `MAILPIT_UI_PORT` en `.env` y vuelva a ejecutar `scripts\start.bat`.
- **`Error: JWT_SECRET invalido` o credenciales faltantes:** Ejecute `scripts\install.bat` o complete las variables obligatorias en `.env`.
- **Error `spawn pg_dump ENOENT` o `transaction_timeout` en Windows local:** Ocurre únicamente al ejecutar `tests/backup.test.js` directamente fuera de Docker con un cliente de PostgreSQL distinto a la versión 16. Ejecute las pruebas mediante `docker compose --profile test run --rm --build backend-test` o use `scripts\backup.bat` / `scripts\restore.bat`.
- **Consultar registros de diagnóstico:** Ejecute `scripts\logs.bat` o `docker compose ps`.
