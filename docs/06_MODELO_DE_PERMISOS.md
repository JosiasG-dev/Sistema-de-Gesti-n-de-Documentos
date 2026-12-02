# 06. Modelo de Permisos y Control de Acceso

**Plataforma web de gestión documental con control de versiones**  
**Referencia de autorización por rol, carpeta y operaciones de versiones**  

---

## 1. Principios Generales

1. **Verificación obligatoria en el backend:** Todas las rutas REST bajo `/api/v1` validan el token JWT, el estado activo de la cuenta, el rol del usuario (`requireRole`) y los permisos sobre la carpeta o archivo (`PermissionService`). Ocultar controles en la interfaz es solo una ayuda visual, nunca el mecanismo de seguridad.
2. **Registro de denegaciones:** Todo intento de acceso o modificación no autorizado devuelve HTTP `403 Forbidden` y se inserta en la bitácora inmutable `audit_logs` con acción `ACCESS_DENIED`.
3. **Ningún acceso directo sin permisos:** Tanto las descargas, vistas previas, comparaciones, comentarios, historial y enlaces compartidos requieren sesión autenticada y permiso válido.

---

## 2. Matriz de Capacidades por Rol

| Operación | Administrador (`admin`) | Editor (`editor`) | Revisor (`reviewer`) | Lector (`reader`) |
|---|---|---|---|---|
| Consultar y descargar documentos en carpetas autorizadas | Sí | Sí | Sí (y los asignados a revisión) | Sí |
| Consultar historial de versiones | Sí | Sí | Sí (autorizados / asignados) | Sí (en carpetas autorizadas) |
| Descargar versiones anteriores | Sí | Sí (con acceso de lectura) | Sí (autorizados / asignados) | Sí (si `can_download_history = 1` en la carpeta) |
| Subir archivos nuevos y nuevas versiones | Sí | Sí (solo con permiso `write`/`admin` en carpeta) | No | No |
| Restaurar una versión histórica como v_N+1 | Sí | Sí (solo con permiso `write`/`admin` en carpeta) | No | No |
| Renombrar o mover documentos | Sí | Sí (solo con permiso `write`/`admin` en carpeta) | No | No |
| Bloquear archivo para edición | Sí | Sí (con permiso `write` en carpeta) | No | No |
| Forzar liberación de bloqueo ajeno | Sí | No | No | No |
| Enviar a papelera / restaurar de papelera | Sí | Sí (con permiso `write` en carpeta) | No | No |
| Vaciar papelera o purgar definitivamente | Sí | No | No | No |
| Comentar y mencionar (`@usuario`) | Sí | Sí | Sí | No |
| Solicitar revisión voluntaria | Sí | Sí (con permiso `write`) | No | No |
| Emitir dictamen de revisión | Sí | No | Sí (si está asignado) | No |
| Administrar usuarios, roles, permisos, bitácora y respaldos | Sí | No | No | No |
| Cambiar preferencia de tema (`light` / `dark`) | Sí (propia) | Sí (propia) | Sí (propia) | Sí (propia) |

---

## 3. Permisos por Carpeta y Herencia (`permissions`)

Cada carpeta puede tener asignaciones explícitas para un usuario específico (`user_id`) o para un rol (`role`) con uno de tres niveles:
- **`read` (Lectura):** Consultar carpeta, listar archivos, ver detalles, descargar versión vigente, consultar historial de versiones y descargar versiones anteriores (controlado adicionalmente por `can_download_history`).
- **`write` (Escritura):** Todo lo de lectura (en editores y administradores) más subir archivos/versiones, renombrar, mover, bloquear/desbloquear, restaurar versiones, asignar etiquetas y enviar a papelera.
- **`admin` (Administración de carpeta):** Todo lo de escritura más administrar los permisos de esa carpeta y sus subcarpetas.

### Reglas de herencia y prioridad
1. Los permisos definidos en una carpeta superior se heredan hacia sus subcarpetas descendientes.
2. Si una carpeta o cualquiera de sus ancestros tiene asignaciones explícitas, únicamente los usuarios y roles incluidos (o el propietario de la carpeta y los Administradores de la plataforma) tienen acceso.
3. Si ni la carpeta ni sus ancestros tienen asignaciones explícitas, se aplica el nivel base del rol (`admin` = admin, `editor` = write, `reviewer` = read, `reader` = read).
4. Los permisos de carpeta **no elevan** los límites del rol del usuario para operaciones de escritura: un **Lector** o **Revisor** nunca puede subir, restaurar, renombrar o eliminar archivos.
5. Los **Revisores** pueden consultar, ver historial y descargar versiones de cualquier documento que tengan explícitamente asignado en la tabla `reviews`, aunque la carpeta padre tenga acceso restringido.

---

## 4. Permiso Granular de Versiones Anteriores (`can_download_history`)

La columna `permissions.can_download_history` (`1` por defecto) permite distinguir entre:
- **Consultar el historial (`GET /api/v1/files/:id/versions`):** Visible para todo usuario con acceso de lectura al archivo.
- **Descargar versiones anteriores (`GET /api/v1/files/:id/versions/:versionNum/download`):** Si una carpeta asigna `can_download_history = 0` a un rol o usuario de solo lectura, dicho usuario puede ver la línea de tiempo del historial pero el backend rechazará la descarga de versiones históricas con `403 ACCESS_DENIED`.
- **Subir versiones nuevas (`POST /api/v1/files/:id/versions`)** y **Restaurar versiones (`POST /api/v1/files/:id/versions/:versionNum/restore`):** Exigen obligatoriamente rol `admin` o `editor` y permiso `write` sobre la carpeta.
- **Inmutabilidad histórica:** Ningún rol (incluyendo `admin`) puede editar una versión histórica ya creada (protegido por trigger en PostgreSQL `file_versions_immutable`).
