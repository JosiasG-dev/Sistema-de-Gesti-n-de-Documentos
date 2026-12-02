# 03. Manual de Administración del Sistema

**Plataforma web de gestión documental con control de versiones**  
**Guía para el Administrador de la Plataforma y Personal de TI**  

---

## 1. Acceso al Panel de Administración

El panel de administración es accesible únicamente para usuarios con el rol **Administrador**.

1. Inicie sesión con su cuenta de administrador (por ejemplo: `admin`).
2. En la barra superior de navegación, aparecerá visible el botón con el escudo **"Administración"**.
3. Al hacer clic, se presentarán tres pestañas principales:
   - **Usuarios y Roles** (RF-02)
   - **Bitácora de Auditoría** (RF-11)
   - **Respaldos y Recuperación** (RF-21)

---

## 2. Gestión de Usuarios y Roles (RF-02)

### 2.1 Los Cuatro Roles del Sistema

| Rol | Alcance y Permisos |
|---|---|
| **Administrador (`admin`)** | Acceso total: gestión de usuarios, roles, asignación de permisos de carpetas, visualización de bitácora, ejecución de respaldos y restauración del sistema. Puede forzar la liberación de bloqueos. |
| **Editor (`editor`)** | Crea carpetas, sube archivos y nuevas versiones, bloquea archivos para edición, comenta y solicita revisiones voluntarias. |
| **Revisor (`reviewer`)** | Revisa versiones puntuales a solicitud de los editores, emite dictamen (*Revisado* o *Con observaciones*), comenta y consulta. |
| **Lector (`reader`)** | Perfil de consulta estricto. Únicamente puede listar, visualizar y descargar documentos de carpetas autorizadas. Cualquier intento de subida, modificación o borrado es bloqueado y registrado en auditoría. |

### 2.2 Alta de un nuevo usuario
1. En la pestaña **Usuarios y Roles**, haga clic en **"Nuevo Usuario"** (o vía API `POST /api/v1/users`).
2. Ingrese:
   - Nombre de usuario único (ej. `mrodriguez`).
   - Correo electrónico institucional (ej. `mrodriguez@empresa.com`).
   - Nombre completo.
   - Contraseña inicial (será hasheada con bcrypt).
   - Rol asignado: Seleccione uno de los 4 roles disponibles.
3. El usuario se creará en estado **Activo**.

### 2.3 Edición y Desactivación de cuentas
- **Modificación de rol o datos:** Puede cambiar el rol o restablecer la contraseña en cualquier momento mediante `PUT /api/v1/users/:id`.
- **Desactivación:** Para suspender el acceso a un colaborador sin destruir su historial ni las versiones que haya subido, desactive su cuenta (`is_active = 0`). Las sesiones activas serán invalidadas inmediatamente.

---

## 3. Asignación de Permisos por Carpeta (RF-12)

La plataforma aplica el principio de mínimo privilegio. Para restringir o delegar carpetas departamentales:

1. Ingrese a la carpeta deseada en el explorador.
2. Haga clic en **"Permisos de carpeta"** (o API `POST /api/v1/permissions`).
3. Puede conceder permisos por **Usuario individual** o por **Rol completo**:
   - **Lectura (`read`):** Permite ver y descargar los archivos.
   - **Escritura (`write`):** Permite subir nuevas versiones, crear subcarpetas y bloquear archivos.
   - **Administración (`admin`):** Permite gestionar permisos y configurar la carpeta.
4. **Regla de oro:** El rol **Lector** nunca puede recibir permisos de escritura; cualquier intento forzado es rechazado por el backend con HTTP 403 y registrado en la bitácora.

---

## 4. Bitácora de Auditoría de Solo-Inserción (RF-11, Sec 5.8)

La bitácora de auditoría cumple con criterios de integridad y trazabilidad:
- **Solo Inserción (*Append-Only*):** La API no expone operaciones de actualización o eliminación y un trigger de PostgreSQL rechaza `UPDATE` y `DELETE`.
- **Límite de confianza:** El trigger no protege contra `TRUNCATE`, la eliminación del trigger ni acciones del propietario de la tabla o de un superusuario. Para una garantía más fuerte, la cuenta de ejecución de la aplicación debe ser distinta de la cuenta dueña del esquema y no tener privilegios DDL ni `TRUNCATE`; las migraciones deben ejecutarse con una cuenta separada. No considere la bitácora resistente a un administrador de PostgreSQL con privilegios elevados.
- **Acciones registradas:**
  - `AUTH_LOGIN` / `AUTH_LOGOUT`: Inicio y cierre de sesión con IP.
  - `AUTH_FAILED`: Intentos fallidos de autenticación.
  - `FILE_UPLOAD`: Subida de nuevo archivo (versión 1).
  - `VERSION_NEW`: Publicación de versiones subsecuentes.
  - `VERSION_RESTORE`: Restauración de versiones anteriores.
  - `FILE_DOWNLOAD`: Descarga de documentos con registro de hash SHA-256.
  - `FILE_LOCK` / `FILE_UNLOCK` / `FILE_UNLOCK_FORCED`: Control de concurrencia y liberaciones forzadas por administrador.
  - `FILE_DELETE` / `FILE_RESTORE_TRASH`: Borrado y recuperación desde la papelera.
  - `ACCESS_DENIED`: Intentos no autorizados bloqueados por el sistema (ej. intentos de escritura por un Lector).
  - `BACKUP_CREATE` / `BACKUP_RESTORE`: Ciclo de vida de respaldos.

---

## 5. Procedimiento Operativo de Respaldos y Restauración (RF-21, Sec 7.3)

### 5.1 Arquitectura del Respaldo Sincronizado
Un respaldo consiste en un archivo `.zip` con:
1. `database.dump`: volcado PostgreSQL en formato custom, generado con `pg_dump`.
2. `storage/<sha256>`: binarios referenciados por las versiones, validados contra su hash SHA-256.
3. `manifest.json`: versión del formato, fecha, responsable, versión del esquema y hashes/tamaños esperados.

La creación y restauración requieren `pg_dump` y `pg_restore` disponibles en el `PATH` del proceso Node.js. El sistema coordina el respaldo con un bloqueo advisory, pero la documentación no afirma que todas las escrituras estén globalmente pausadas.

### 5.2 Generación de Respaldo Manual
1. Ingrese a la pestaña **Respaldos y Recuperación**.
2. Haga clic en el botón azul **"+ Generar respaldo manual ahora"**.
3. El sistema empaquetará el volcado y los binarios validados en un archivo ZIP con nombre `respaldo_<fecha>_<id>.zip` dentro del directorio configurado como `BACKUPS_DIR`.
4. El respaldo figurará en la tabla con su tamaño exacto y estado **Completado**. Puede descargarlo a un medio de almacenamiento externo seguro mediante el botón **"Descargar ZIP"**.

### 5.3 Respaldos Automáticos Programados
El planificador del backend (`node-cron`) ejecuta automáticamente las siguientes tareas:
- **Respaldos automáticos:** Todos los días a las **02:00 AM**, creando un paquete completo etiquetado como `Sistema (Programado)`.
- **Depuración de papelera:** Diariamente a las **03:00 AM**, elimina permanentemente los archivos en papelera que hayan superado el periodo de retención (30 días).
- **Liberación de bloqueos huérfanos:** Cada **5 minutos**, desbloquea archivos cuyos bloqueos hayan superado el tiempo de inactividad (30 minutos).

### 5.4 Procedimiento de Restauración ante Desastres (DRP)

> [!WARNING]
> La restauración sobrescribirá el estado de la base de datos actual y repondrá los binarios con los contenidos en el punto de respaldo seleccionado.

#### Opción A: Restauración desde la Interfaz Web (Recomendada)
1. En la pestaña **Respaldos y Recuperación**, localice el punto de respaldo deseado.
2. Haga clic en el botón naranja **"Restaurar sistema"**.
3. Confirme el cuadro de diálogo. El sistema:
   - Cerrará temporalmente las conexiones a la base de datos.
   - Restaurará `database.dump` con `pg_restore` y sincronizará los binarios validados con el directorio configurado como `STORAGE_DIR`.
   - Reinicializará el motor de datos.
   - Registrará el evento `BACKUP_RESTORE` en la auditoría.
4. La página se recargará automáticamente reflejando el estado restaurado.

#### Opción B: Restauración Manual en Servidor (En caso de caída total)
1. Detenga el servicio de Node.js.
2. Descomprima el archivo `respaldo_XXXX.zip`.
3. Configure `pg_restore` para restaurar `database.dump` en una instancia PostgreSQL compatible, siguiendo el procedimiento de recuperación aprobado para su entorno.
4. Copie los binarios de `storage/` al directorio configurado como `STORAGE_DIR`.
5. Inicie el servicio de Node.js (`npm start`) y verifique la salud de la API y la integridad de los documentos restaurados.
