# 03. Manual de Administración del Sistema

**Plataforma web de gestión documental con control de versiones**  
**Guía para el Administrador de la Plataforma y Personal de TI**  

---

## 1. Acceso al Panel de Administración

El panel de administración es accesible únicamente para usuarios con el rol **Administrador**.

1. Inicie sesión con su cuenta de administrador (por ejemplo: `admin`).
2. En la barra superior de navegación, aparecerá visible el botón con el escudo **"Administración"**.
3. Al hacer clic, se presentarán seis secciones organizadas:
   - **Panel principal:** Resumen operativo real desde PostgreSQL con contadores, distribución de roles, estado del último respaldo, documentos modificados recientemente, actividad reciente de bitácora y accesos directos.
   - **Usuarios y Roles** (RF-02): Alta, búsqueda, filtrado, edición, activación/desactivación lógica de cuentas y resumen básico de actividad (último acceso, versiones publicadas y eventos en bitácora).
   - **Permisos por Carpeta** (RF-12): Gestión de accesos por carpeta y consulta de permisos por usuario (incluyendo control de descarga de versiones anteriores).
   - **Bitácora de Auditoría** (RF-11): Consulta paginada y filtrada de eventos de solo inserción.
   - **Respaldos y Recuperación** (RF-21): Generación manual, descarga ZIP y restauración del sistema.
   - **Configuración:** Parámetros operativos vigentes del sistema (límite de subida, tiempos de bloqueo, retención de papelera, motor de BD y correo).

Además, desde el botón **"Ir a Archivos y Carpetas"** (y en el explorador principal), los usuarios autorizados pueden crear, renombrar, mover y enviar carpetas o documentos a la papelera conservando la trazabilidad.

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
- **Modificación de rol o datos:** En la pestaña **Usuarios y Roles**, haga clic en **"Editar"** sobre cualquier cuenta para modificar su nombre completo, correo electrónico, rol, contraseña (opcional, mínimo 8 caracteres) o estado activo/inactivo (`PUT /api/v1/users/:id`).
- **Validaciones de integridad:** El sistema impide nombres de usuario y correos electrónicos duplicados, rechaza contraseñas de menos de 8 caracteres y bloquea cualquier intento de desactivar o degradar al último administrador activo del sistema.
- **Desactivación lógica:** Use el botón **"Desactivar"** (o `DELETE /api/v1/users/:id`) para suspender el acceso de una cuenta sin borrar ni alterar su historial de autoría en versiones, carpetas, comentarios o bitácora.

---

## 3. Asignación de Permisos por Carpeta y Usuario (RF-12)

La plataforma aplica el principio de mínimo privilegio. Consulte el detalle completo en [06. Modelo de Permisos](file:///c:/Users/josia/Downloads/Antigravity/Producto_Integrador/docs/06_MODELO_DE_PERMISOS.md).

1. Desde **Administración → Permisos por Carpeta** (o mediante el botón de escudo en una carpeta del explorador):
   - **Modo "Gestionar por Carpeta":** Seleccione cualquier carpeta, consulte sus permisos directos y heredados, asigne permisos a un usuario o rol (`Lectura`, `Escritura` o `Administración`), configure si se permite **descargar versiones anteriores** (`can_download_history`), modifique niveles o revoque accesos existentes.
   - **Modo "Consultar por Usuario":** Seleccione un usuario para inspeccionar tanto sus asignaciones explícitas (directas o por rol) como su nivel de acceso efectivo y permiso de descarga histórica en cada carpeta del sistema.
2. **Registro obligatorio:** Toda creación, actualización o revocación de permisos se registra en `audit_logs` (`PERMISSION_CREATE`, `PERMISSION_UPDATE`, `PERMISSION_DELETE`).
3. **Separación por rol:** Los roles **Lector** y **Revisor** nunca pueden subir versiones, restaurar versiones, renombrar ni eliminar archivos, incluso si existiera una regla de carpeta permisiva.

---

## 4. Bitácora de Auditoría de Solo-Inserción (RF-11, Sec 5.8)

La bitácora de auditoría cumple con criterios de integridad y trazabilidad:
- **Solo Inserción (*Append-Only*):** La API no expone operaciones de actualización o eliminación y un trigger de PostgreSQL rechaza `UPDATE` y `DELETE`.
- **Separación efectiva de roles:** La API usa una cuenta runtime distinta de la cuenta migradora/propietaria. El runtime solo tiene `SELECT` e `INSERT` en `audit_logs`; no puede actualizar, borrar, truncar, desactivar el trigger ni crear objetos en el esquema. La cuenta migradora es la única que ejecuta migraciones y puede cambiar el esquema.
- **Límite de confianza:** Un administrador bootstrap o superusuario de PostgreSQL puede cambiar roles, alterar objetos o eludir estas protecciones. Mantenga sus credenciales fuera del backend y no las use para ejecutar la API. La bitácora no se considera resistente a un administrador de PostgreSQL con privilegios elevados.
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

### 4.1 Aprovisionamiento de roles PostgreSQL
1. Configure `.env` con tres usuarios/contraseñas diferentes: bootstrap, runtime (`DB_USER`) y migrador (`DB_MIGRATION_USER`). No copie credenciales bootstrap a `backend\.env`.
2. Para un volumen nuevo, inicie PostgreSQL y ejecute `docker compose run --rm db-roles`.
3. Para un volumen existente, configure `DB_BOOTSTRAP_USER` con el rol administrador que ya existe en PostgreSQL y `DB_LEGACY_OWNER` con el propietario anterior (por ejemplo, el antiguo usuario de la aplicación); mantenga su contraseña actual como `DB_BOOTSTRAP_PASSWORD` hasta ejecutar el aprovisionamiento.
4. Detenga la API antes de aprovisionar roles en un volumen que ya esté en uso. Ejecute `docker compose run --rm db-roles`; el proceso transfiere los objetos existentes al migrador y establece los permisos runtime.
5. Configure `backend\.env` con los datos runtime y migración y reinicie la API. No ejecute la API ni el seed con las credenciales bootstrap.
6. Para crear una base de pruebas dedicada, créela con propietario migrador y ejecute `docker compose run --rm -e PGDATABASE=<nombre> db-roles` para configurar sus permisos antes de iniciar la suite.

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
