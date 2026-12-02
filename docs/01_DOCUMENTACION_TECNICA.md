# 01. Documentación Técnica de la Plataforma

**Proyecto:** Plataforma web de gestión documental con control de versiones  
**Versión:** 1.0  
**Fecha:** Noviembre 2026  
**Destinatario:** Dirección de Operaciones y Equipo de TI  

---

## 1. Arquitectura del Sistema

La plataforma implementa una arquitectura **cliente-servidor de tres capas desacopladas**, conforme a lo especificado en la sección 9 del documento de requerimientos:

```mermaid
graph TD
    subgraph Capa_Cliente [1. Capa Cliente / Frontend - SPA]
        UI[Navegador Web: React 19 + TypeScript + Vite]
        UI_Components[Explorador de Archivos | Línea de Tiempo | Visor Diff | Admin Panel]
    end

    subgraph Capa_Logica [2. Capa Backend / Lógica de Negocio]
        API[API RESTful /api/v1 - Node.js & Express]
        AuthModule[Autenticación JWT & Middleware RBAC]
        VersionModule[Módulo de Versiones Atómicas]
        LockManager[Gestor de Concurrencia y Bloqueos]
        DiffEngine[Motor de Comparación Metadatos & Líneas]
        Scheduler[Planificador de Tareas Automáticas]
        AuditEngine[Motor de Auditoría Solo-Inserción]
    end

    subgraph Capa_Persistencia [3. Capa de Persistencia Sincronizada]
        DB[(PostgreSQL 16)]
        Storage[(Almacenamiento Físico Direccionable por Hash SHA-256)]
        Backups[(Archivos de Respaldo ZIP Sincronizados)]
    end

    UI -->|HTTPS / JSON REST| API
    API --> AuthModule
    API --> VersionModule
    API --> LockManager
    API --> DiffEngine
    API --> Scheduler
    API --> AuditEngine

    VersionModule -->|Metadatos / Transacciones ACID| DB
    VersionModule -->|Binarios Deduplicados por Hash| Storage
    AuditEngine -->|Solo Inserción| DB
    Scheduler -->|Respaldos Automáticos| Backups
```

### 1.1 Capa de Frontend (SPA)
- **Tecnología:** React 19, TypeScript, Vite.
- **Enfoque de diseño:** Aplicación de página única (*Single Page Application*), accesible según **WCAG 2.1 nivel AA**.
- **Vocabulario:** Redactado estrictamente en lenguaje cotidiano, eliminando jerga de Git (`commit`, `branch`, `revert`) y sustituyéndola por conceptos claros (`Subir archivo`, `Historial de cambios`, `Restaurar versión`).

### 1.2 Capa de Backend (API REST)
- **Tecnología:** Node.js v26 LTS, Express framework.
- **Ruta base:** Versionada bajo `/api/v1`.
- **Formato de intercambio:** JSON estandarizado con códigos de estado HTTP semánticos (200, 201, 400, 401, 403, 404, 409, 500).
- **Documentación interactiva:** OpenAPI 3.0 con Swagger UI en `/api/docs`.

### 1.3 Capa de Persistencia y Almacenamiento
- **Base de datos relacional:** PostgreSQL 16. El esquema se crea y actualiza mediante migraciones SQL versionadas; la aplicación no implementa un modo SQLite ni una capa de compatibilidad con MySQL.
- **Separación de privilegios:** Docker usa una cuenta bootstrap solo para aprovisionar. La API se conecta como rol runtime, sin propiedad de tablas/esquema, sin DDL ni `TRUNCATE`; el rol migrador aplica DDL y posee el esquema. El runtime recibe DML en tablas de negocio y únicamente `SELECT`/`INSERT` sobre `audit_logs`; no puede modificar `schema_migrations`. La API vuelve a aplicar estas concesiones tras las migraciones.
- **Almacenamiento de binarios direccionable por contenido (CAS):** Los archivos físicos se guardan en el directorio `storage/` nombrados por su hash SHA-256 (`storage/{sha256}`).
  - **Deduplicación:** Si dos usuarios suben un archivo idéntico, o se restaura una versión previa, no se duplica el almacenamiento físico en disco; múltiples registros de versiones apuntan al mismo bloque SHA-256.
  - **Integridad:** Cada descarga verifica la suma de comprobación SHA-256 para garantizar que ningún binario ha sido alterado.
- **Respaldos:** Se genera un ZIP que contiene `database.dump` (formato custom de `pg_dump`), los binarios referenciados y `manifest.json`; la restauración usa `pg_restore`. Se requieren las herramientas cliente de PostgreSQL disponibles en el `PATH`.

---

## 2. Modelo de Datos Relacional

### 2.1 Diagrama Entidad-Relación (ERD)

```mermaid
erDiagram
    USUARIO ||--o{ CARPETA : "es propietario de"
    USUARIO ||--o{ ARCHIVO : "bloquea"
    USUARIO ||--o{ VERSION : "es autor de"
    USUARIO ||--o{ PERMISO : "recibe"
    USUARIO ||--o{ COMENTARIO : "escribe"
    USUARIO ||--o{ NOTIFICACION : "recibe"
    USUARIO ||--o{ AUDITORIA : "ejecuta accion"
    USUARIO ||--o{ RESPALDO : "solicita"

    CARPETA ||--o{ CARPETA : "contiene subcarpetas"
    CARPETA ||--o{ ARCHIVO : "contiene"
    CARPETA ||--o{ PERMISO : "tiene asignado"

    ARCHIVO ||--|{ VERSION : "posee historial"
    ARCHIVO ||--o{ COMENTARIO : "recibe"
    ARCHIVO ||--o{ ARCHIVO_ETIQUETA : "posee"
    ARCHIVO ||--o{ REVISION : "es objeto de"
    ARCHIVO ||--o{ ENLACE_COMPARTIDO : "se comparte mediante"

    ETIQUETA ||--o{ ARCHIVO_ETIQUETA : "clasifica"
    VERSION ||--o{ INDICE_CONTENIDO : "texto indexado"

    USUARIO {
        int id PK
        string username UK
        string email UK
        string password_hash
        string full_name
        string role "admin | editor | reviewer | reader"
        int is_active
        datetime created_at
    }

    CARPETA {
        int id PK
        string name
        int parent_id FK
        int owner_id FK
        int is_deleted
        datetime created_at
    }

    ARCHIVO {
        int id PK
        string name
        int folder_id FK
        int current_version_id FK
        int is_locked
        int locked_by_id FK
        datetime locked_at
        string review_status
        int is_deleted
        datetime deleted_at
    }

    VERSION {
        int id PK
        int file_id FK
        int version_number
        int author_id FK
        string comment
        int size_bytes
        string sha256_hash
        string storage_path
        string mime_type
        string extension
        datetime created_at
    }

    PERMISO {
        int id PK
        int folder_id FK
        int user_id FK
        string role
        string access_level "read | write | admin"
    }

    AUDITORIA {
        int id PK
        int user_id FK
        string user_name
        string action
        string object_type
        string object_id
        string detail
        string ip_address
        datetime created_at
    }
```

### 2.2 Diccionario de Datos

| Tabla | Propósito | Reglas de Integridad |
|---|---|---|
| `users` | Cuentas de usuario, preferencias visuales y roles de acceso. | `username` y `email` únicos. Contraseña hasheada con bcrypt. `theme_preference` (`light`/`dark`) por usuario. |
| `folders` | Jerarquía multinivel de carpetas. | `parent_id` autoreferencial con borrado en cascada controlado. |
| `files` | Fichas de archivos de la plataforma. | Referencia a `current_version_id` vigente. Manejo de borrado suave (`is_deleted`, `deleted_at`). |
| `versions` | Historial inmutable de versiones de cada archivo. | Par único `(file_id, version_number)`. Comentario obligatorio. Ruta basada en hash SHA-256. |
| `permissions` | Permisos explícitos por carpeta. | Niveles: `read`, `write`, `admin`. Aplicables por usuario o rol, más bandera `can_download_history` (`0`/`1`) para controlar descarga de versiones anteriores. |
| `comments` | Hilos de comentarios y colaboración. | Soporte de menciones `@usuario` en formato JSON y vinculación a versión específica o global del archivo. |
| `tags` / `file_tags` | Taxonomía de etiquetas y categorías de archivos. | Relación muchos a muchos. Código de color hexadecimal para la interfaz. |
| `reviews` | Flujo de revisión opcional voluntaria. | Estados: `pending`, `reviewed`, `changes_requested`. No bloquea subida ni descarga. |
| `notifications` | Avisos dentro de la plataforma. | Destinatario, tipo de aviso, estado de lectura (`is_read`). |
| `audit_logs` | Bitácora de auditoría inmutable de solo inserción. | Prohibición absoluta de endpoints `UPDATE` o `DELETE`. Registra accesos, subidas, descargas, cambios de versión y denegaciones. |
| `backups` | Registro de copias de seguridad de BD y almacenamiento. | Registra fecha, tamaño en bytes, resultado (`success`/`failed`) y ruta al archivo ZIP. |
| `shared_links` | Enlaces temporales con vencimiento. | Token criptográfico aleatorio de 48 caracteres hexadecimales, fecha de expiración y contador de accesos. |
| `file_content_index` | Índice para búsqueda por contenido. | Almacena el texto extraído de archivos de texto plano y PDFs para consultas en subsegundos. |

---

## 3. Justificación de Decisiones Tecnológicas (Sección 9.3 y 13)

Conforme a las indicaciones del documento oficial del proyecto, el equipo de desarrollo documenta y justifica las decisiones adoptadas:

1. **Backend en Node.js 26 con Express:**
   - Sugerido formalmente en la sección 9.2. Proporciona alto rendimiento con I/O no bloqueante ideal para *streaming* de archivos pesados (hasta 500 MB) y cálculo criptográfico de hashes SHA-256.
2. **Persistencia con PostgreSQL:**
   - El backend se conecta a PostgreSQL mediante `pg`, con roles runtime y migrador separados. El esquema se versiona en migraciones SQL y los respaldos utilizan `pg_dump`/`pg_restore` con el rol migrador; no se usa SQLite ni se declara compatibilidad con otros motores.
   - El aprovisionamiento inicial de roles se ejecuta con `docker compose run --rm db-roles`. En una base existente, configure `DB_BOOTSTRAP_USER` con el administrador de PostgreSQL existente y `DB_LEGACY_OWNER` con el propietario anterior antes de ejecutarlo.
3. **Almacenamiento Direccionable por Hash (CAS):**
   - Responde directamente al requerimiento 5.5 ("Los archivos se nombran utilizando el hash de su contenido... permite detectar archivos duplicados"). Se logra deduplicación física automática y verificación de integridad criptográfica SHA-256.
4. **Seguridad, Criptografía y Almacenamiento de Sesión:**
   - Hasheo de contraseñas con **bcrypt** (salt rounds 10), cumpliendo el estándar del requerimiento 8.1.
   - Autenticación mediante **JWT** (`HS256`, duración configurable de `8h`) enviada en cabecera `Authorization: Bearer` y verificación en cada endpoint protegido, junto con cabecera anti-CSRF `X-Requested-With: XMLHttpRequest` en mutaciones y Helmet CSP (`script-src 'self'`).
   - **Evaluación `localStorage` vs cookie `HttpOnly`:** Actualmente la SPA conserva el token en `localStorage` (`frontend/src/api.ts`), lo que simplifica el despliegue SPA desacoplado (`localhost:3000` → `localhost:4000`) y permite progreso de subida XHR sin exponer cookies entre puertos distintos, aunque un fallo XSS permitiría leer el token. Para un entorno productivo bajo un mismo dominio con HTTPS, la migración recomendada consiste en emitir el JWT en una cookie `HttpOnly; Secure; SameSite=Strict` y mantener validación CSRF dedicada.
5. **Auditoría Append-Only (Solo Inserción):**
   - El esquema y la capa de servicios no exponen ninguna instrucción de actualización ni eliminación sobre la tabla `audit_logs`, garantizando trazabilidad legal y forense íntegra (RF-11, Sec 5.8).

---

## 4. Contrato de la API REST (OpenAPI / Swagger)

La API se encuentra documentada bajo la especificación OpenAPI 3.0:
- **Especificación JSON en vivo:** `GET /api/v1/swagger.json`
- **Interfaz Interactiva Swagger UI:** `GET /api/docs`

### Resumen de Endpoints Principales:

| Método | Endpoint | Descripción | Requerimiento |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | Inicio de sesión con usuario y contraseña | RF-01 |
| `GET` | `/api/v1/auth/me` | Consulta del perfil de sesión actual | RF-01 |
| `POST` | `/api/v1/auth/logout` | Cierre de sesión y registro de auditoría | RF-01 |
| `PUT` | `/api/v1/auth/preferences` | Guardar preferencia visual (`light` / `dark`) del usuario autenticado | Sec. 6 |
| `GET` | `/api/v1/users` | Listado y búsqueda de usuarios del sistema (Admin) | RF-02 |
| `POST` | `/api/v1/users` | Creación de usuario y asignación de rol (Admin) | RF-02 |
| `PUT` | `/api/v1/users/:id` | Edición de usuario, rol, contraseña y estado (Admin) | RF-02 |
| `DELETE` | `/api/v1/users/:id` | Desactivación lógica de usuario (Admin) | RF-02 |
| `GET` | `/api/v1/permissions/folder/:folderId` | Consultar permisos directos y heredados de una carpeta | RF-12 |
| `GET` | `/api/v1/permissions/user/:userId` | Consultar permisos explícitos y efectivos de un usuario (Admin) | RF-12 |
| `POST` | `/api/v1/permissions` | Asignar o actualizar permiso (incluye `can_download_history`) | RF-12 |
| `DELETE` | `/api/v1/permissions/:id` | Revocar permiso de carpeta | RF-12 |
| `GET` | `/api/v1/files/assigned/reviews` | Listar documentos asignados al revisor actual | RF-16 |
| `PUT` | `/api/v1/files/:id` | Renombrar o mover archivo (sin crear versión nueva) | RF-03 |
| `GET` | `/api/v1/system/config` | Consultar configuración operativa, métricas, distribución de roles, documentos recientes y actividad reciente (Admin) | Sec. 7 |
| `GET` | `/api/v1/folders` | Exploración de la jerarquía de carpetas | RF-04 |
| `POST` | `/api/v1/folders` | Creación de carpeta | RF-04 |
| `PUT` | `/api/v1/folders/:id` | Renombrar o mover carpeta dentro de la jerarquía (validando ciclos) | RF-04 |
| `DELETE` | `/api/v1/folders/:id` | Envío recursivo de carpeta y archivos a la papelera | RF-04, RF-10 |
| `GET` | `/api/v1/files` | Listado de archivos por carpeta | RF-03 |
| `POST` | `/api/v1/files` | Subida de archivo nuevo (Versión 1 inicial) | RF-03, RF-05 |
| `GET` | `/api/v1/files/:id/versions` | Historial cronológico de versiones | RF-06, RF-07 |
| `POST` | `/api/v1/files/:id/versions` | Subida de nueva versión consecutiva | RF-05, RF-06 |
| `POST` | `/api/v1/files/:id/versions/:v/restore` | Restauración de versión previa creando v_N+1 | RF-07 |
| `POST` | `/api/v1/files/:id/lock` | Bloqueo de archivo para edición exclusiva | RF-08 |
| `POST` | `/api/v1/files/:id/unlock` | Liberación de bloqueo (usuario o admin forzado) | RF-08 |
| `GET` | `/api/v1/files/:id/diff` | Comparación de metadatos y diferencias de texto | RF-13 |
| `GET` | `/api/v1/files/:id/preview` | Vista previa de imágenes, PDF y texto | RF-18 |
| `GET` | `/api/v1/search` | Búsqueda por nombre, autor, fecha, etiquetas y contenido | RF-09, RF-19 |
| `GET` | `/api/v1/trash` | Listado de archivos en papelera | RF-10 |
| `POST` | `/api/v1/trash/:id/restore` | Restauración de archivo con historial intacto | RF-10 |
| `GET` | `/api/v1/audit` | Bitácora inmutable de auditoría (Admin) | RF-11 |
| `GET` | `/api/v1/backups` | Listado de respaldos sincronizados | RF-21 |
| `POST` | `/api/v1/backups` | Ejecución de respaldo manual del sistema | RF-21 |
| `POST` | `/api/v1/backups/:id/restore`| Restauración del sistema desde un respaldo | RF-21 |
| `POST` | `/api/v1/files/:id/share` | Generación de enlace de consulta temporal | RF-20 |
| `GET` | `/api/v1/share/:token` | Consulta pública de archivo compartido | RF-20 |
