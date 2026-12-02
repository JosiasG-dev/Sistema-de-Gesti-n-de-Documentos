# Plataforma web de gestión documental

Aplicación web para administrar carpetas y documentos, conservar su historial de versiones y controlar el acceso por usuario y rol. Los metadatos se guardan en PostgreSQL y los archivos se almacenan por SHA-256 en el sistema de archivos.

## Funcionalidades principales

- Inicio de sesión con roles de administración, edición, revisión y consulta.
- Organización de documentos en carpetas jerárquicas (crear, renombrar, mover y enviar a papelera), traslado de archivos y permisos heredados.
- Subidas en streaming (hasta 500 MB), bloqueo de edición e historial inmutable de versiones.
- Comentarios, menciones, etiquetas, revisiones opcionales y notificaciones.
- Búsqueda por metadatos y texto, vistas previas autenticadas y enlaces compartidos con vencimiento.
- Panel administrativo completo (usuarios, permisos, bitácora append-only paginada, respaldos y configuración) y selector persistente de tema claro/oscuro por usuario.
- Interfaz web React accesible, progreso de carga real y API documentada con OpenAPI/Swagger.

## Tecnologías

| Componente | Tecnología |
|---|---|
| Interfaz web | React 19, TypeScript, Vite y Lucide React |
| API | Node.js, Express y JavaScript ES modules |
| Datos relacionales | PostgreSQL 16, `pg` y migraciones SQL versionadas |
| Archivos | Sistema de archivos local, SHA-256, streams y detección de tipo real |
| Seguridad | JWT, bcryptjs, Helmet, CORS, limitación de intentos y permisos por carpeta |
| Correo de desarrollo | Mailpit y Nodemailer |
| Pruebas | Node.js test runner y Supertest |
| Entorno local | Docker Compose |

## Requisitos

- Docker Desktop con Docker Compose.
- Node.js 20 o posterior.
- Herramientas cliente de PostgreSQL 16 (`pg_dump` y `pg_restore`) en el `PATH` para ejecutar las pruebas de recuperación de respaldos.

## Instalación local en Windows

Desde PowerShell, en la carpeta del proyecto (si PowerShell bloquea `npm.ps1` por `ExecutionPolicy`, use `npm.cmd` en lugar de `npm`):

1. Copie la configuración de ejemplo para Docker Compose y para el backend:

   ```powershell
   Copy-Item .env.example .env
   Copy-Item backend\.env.example backend\.env
   ```

2. Reemplace `JWT_SECRET` en ambos archivos por un valor aleatorio de al menos 32 caracteres. Defina contraseñas aleatorias diferentes para `DB_BOOTSTRAP_PASSWORD`, `DB_PASSWORD` y `DB_MIGRATION_PASSWORD` en `.env`; copie las variables de conexión de runtime y migración a `backend\.env`. Puede generar secretos con:

   ```powershell
   node --input-type=module -e "import { randomBytes } from 'node:crypto'; console.log(randomBytes(32).toString('hex'))"
   ```

   `DB_BOOTSTRAP_USER` es solo para administrar PostgreSQL y no debe usarse en la API. La API usa `DB_USER` y el proceso de migraciones usa `DB_MIGRATION_USER`.

3. Inicie PostgreSQL 16 y Mailpit, y configure los roles separados:

   ```powershell
   docker compose up -d postgres mailpit
   docker compose ps
   docker compose run --rm db-roles
   ```

   Ejecute `db-roles` después de crear PostgreSQL y cada vez que cambie las credenciales de los roles. En instalaciones nuevas, el volumen se inicializa con el usuario bootstrap configurado. Para volúmenes existentes, indique el usuario propietario anterior en `DB_LEGACY_OWNER`; el aprovisionamiento transfiere sus objetos al usuario migrador. PostgreSQL se publica solo en `127.0.0.1`; el puerto se define mediante `DB_PORT` (5432 por defecto). Mailpit está disponible en `localhost:8025`.

4. Instale dependencias y configure una contraseña segura para las cuentas de ejemplo antes de preparar el esquema:

   ```powershell
   npm ci --prefix backend
   npm ci --prefix frontend
   $env:SEED_PASSWORD = Read-Host "Define la contraseña inicial (mínimo 12 caracteres)"
   npm --prefix backend run seed
   ```

   El seed solo inserta los datos de ejemplo en una base vacía. La contraseña se define localmente mediante `SEED_PASSWORD`; no se guarda en el repositorio ni se muestra en pantalla.

5. Inicie la API y la aplicación web en terminales separadas:

   ```powershell
   npm --prefix backend run dev
   ```

   ```powershell
   npm --prefix frontend run dev
   ```

   Abra `http://localhost:3000`. La API está disponible en `http://localhost:4000/api/v1`; la documentación interactiva está en `http://localhost:4000/api/docs` y el documento OpenAPI en `http://localhost:4000/api/v1/swagger.json`.

## Configuración

El backend lee `backend\.env`. Use `DATABASE_URL` o configure las variables individuales:

| Variable | Uso |
|---|---|
| `DATABASE_URL` | Conexión PostgreSQL para las operaciones de la API. |
| `DATABASE_MIGRATION_URL` | Conexión independiente para aplicar migraciones y respaldos; si se omite, se usan las variables `DB_MIGRATION_*`. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexión de ejecución de la API, con privilegios limitados. |
| `DB_MIGRATION_USER`, `DB_MIGRATION_PASSWORD` | Cuenta propietaria del esquema usada por migraciones y `pg_dump`/`pg_restore`; no debe usarse para servir peticiones. |
| `DB_BOOTSTRAP_USER`, `DB_BOOTSTRAP_PASSWORD` | Credenciales administrativas usadas únicamente por Docker para crear/configurar roles; no copiarlas a `backend\.env`. |
| `DB_POOL_MAX` | Máximo de conexiones del pool. |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Firma y duración de las sesiones. El secreto es obligatorio y debe tener al menos 32 caracteres. |
| `CORS_ORIGIN` | Orígenes web permitidos; se admiten varios separados por comas. |
| `MAX_FILE_SIZE_MB` | Tamaño máximo de subida; por defecto, 500 MB. |
| `STORAGE_DIR`, `STORAGE_TEMP_DIR`, `BACKUPS_DIR` | Directorios de archivos, subidas temporales y respaldos. |
| `LOCK_TIMEOUT_MINUTES`, `TRASH_RETENTION_DAYS` | Duración de bloqueos y conservación de la papelera. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` | Entrega de notificaciones por correo. En desarrollo, Mailpit escucha en `127.0.0.1:1025`. |

Las migraciones versionadas de `backend/src/db/migrations/` se aplican al iniciar la API o el seed mediante la cuenta migradora. El proceso de inicio concede al runtime DML sobre tablas de negocio y solo `SELECT`/`INSERT` sobre `audit_logs`; no puede ejecutar DDL, `TRUNCATE` ni modificar `schema_migrations`. No ejecute el seed sobre una base de datos que contenga información que quiera conservar.

## Pruebas y cobertura

Las pruebas de integración requieren una base PostgreSQL **dedicada**, cuyo nombre termine en `_test`; la suite se niega a ejecutarse contra una base con otro nombre. Créela una vez:

```powershell
docker compose exec -T postgres psql -U document_admin -d postgres -c "CREATE DATABASE document_management_test OWNER document_migrator;"
docker compose run --rm -e PGDATABASE=document_management_test db-roles
```

Use los nombres reales de `DB_BOOTSTRAP_USER` y `DB_MIGRATION_USER` si los personalizó.

En cada terminal donde ejecute pruebas, configure la conexión de esa ejecución:

```powershell
$env:DB_NAME = "document_management_test"
npm --prefix backend test
Remove-Item Env:DB_NAME
```

Las pruebas toman el resto de la conexión y los secretos desde `backend\.env`; no use credenciales de ejemplo ni la base de datos de desarrollo.

La suite se ejecuta en serie porque la prueba de recuperación restaura la base completa desde un respaldo. Para generar el informe de cobertura:

```powershell
npm --prefix backend run test:coverage
```

El comando de cobertura informa por separado servicios de versiones, bloqueos y permisos, y aplica a cada uno un umbral mínimo de 71% en líneas.

Las pruebas de respaldos llaman a `pg_dump` y `pg_restore` en la máquina que ejecuta Node.js. Instale las herramientas cliente de PostgreSQL 16 y agregue su carpeta `bin` al `PATH` si esos comandos no están disponibles.

Para validar la compilación del frontend:

```powershell
npm --prefix frontend run build
```

La cobertura y los resultados de pruebas se deben tomar del informe generado en el entorno de ejecución; este README no declara porcentajes que no se hayan medido.
