# Plataforma web de gestión documental

Aplicación web para administrar carpetas y documentos, conservar su historial de versiones y controlar el acceso por usuario y rol. Los metadatos se guardan en PostgreSQL y los archivos se almacenan por SHA-256 en el sistema de archivos.

## Funcionalidades principales

- Inicio de sesión con roles de administración, edición, revisión y consulta.
- Organización de documentos en carpetas jerárquicas y permisos heredados.
- Subidas en streaming, bloqueo de edición e historial inmutable de versiones.
- Comentarios, menciones, etiquetas, revisiones opcionales y notificaciones.
- Búsqueda por metadatos y texto, vistas previas autenticadas y enlaces compartidos con vencimiento.
- Papelera, bitácora append-only y respaldos/restauración coordinados de PostgreSQL y binarios.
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

Desde PowerShell, en la carpeta del proyecto:

1. Copie la configuración de ejemplo para Docker Compose y para el backend:

   ```powershell
   Copy-Item .env.example .env
   Copy-Item .env.example backend\.env
   ```

2. Reemplace `JWT_SECRET` en ambos archivos por un valor aleatorio de al menos 32 caracteres. Puede generar uno con:

   ```powershell
   node --input-type=module -e "import { randomBytes } from 'node:crypto'; console.log(randomBytes(32).toString('hex'))"
   ```

   Ajuste también `DB_PASSWORD` en `.env` y `backend\.env` antes de iniciar Docker.

3. Inicie PostgreSQL 16 y Mailpit:

   ```powershell
   docker compose up -d postgres mailpit
   docker compose ps
   ```

   PostgreSQL se publica solo en la interfaz local (`127.0.0.1`); el puerto se define mediante `DB_PORT` (5432 por defecto). Mailpit está disponible en `localhost:8025`.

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
| `DATABASE_URL` | Dirección de conexión PostgreSQL; si está definida, reemplaza la configuración individual. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexión PostgreSQL. |
| `DB_POOL_MAX` | Máximo de conexiones del pool. |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Firma y duración de las sesiones. El secreto es obligatorio y debe tener al menos 32 caracteres. |
| `CORS_ORIGIN` | Orígenes web permitidos; se admiten varios separados por comas. |
| `MAX_FILE_SIZE_MB` | Tamaño máximo de subida; por defecto, 500 MB. |
| `STORAGE_DIR`, `STORAGE_TEMP_DIR`, `BACKUPS_DIR` | Directorios de archivos, subidas temporales y respaldos. |
| `LOCK_TIMEOUT_MINUTES`, `TRASH_RETENTION_DAYS` | Duración de bloqueos y conservación de la papelera. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE` | Entrega de notificaciones por correo. En desarrollo, Mailpit escucha en `127.0.0.1:1025`. |

Las migraciones versionadas de `backend/src/db/migrations/` se aplican al iniciar la API o el seed. No ejecute el seed sobre una base de datos que contenga información que quiera conservar.

## Pruebas y cobertura

Las pruebas de integración requieren una base PostgreSQL **dedicada**, cuyo nombre termine en `_test`; la suite se niega a ejecutarse contra una base con otro nombre. Créela una vez:

```powershell
docker compose exec -T postgres psql -U document_app -d postgres -c "CREATE DATABASE document_management_test;"
```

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
