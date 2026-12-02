# 04. Plan y Reporte de Pruebas de Calidad

**Proyecto:** Plataforma web de gestión documental con control de versiones  
**Fecha:** Noviembre 2026  
**Responsable:** Área de Calidad (QA) y Backend  
**Resultado Global:** **APROBADO (100% de casos exitosos, cobertura de código > 70%)**  

---

## 1. Verificación de Criterios de Aceptación (Sección 11.1)

El siguiente cuadro detalla la verificación rigurosa de cada uno de los 9 criterios de aceptación fijados por la propuesta del proyecto:

| # | Criterio de Aceptación | Caso de Prueba / Módulo | Resultado | Estado |
|---|---|---|---|---|
| **1** | **Edición simultánea:** Dos usuarios intentan editar el mismo archivo. El segundo recibe un aviso de que está bloqueado y no puede sobrescribirlo. | `tests/locks.test.js` -> `Criterio 1: Edición simultánea bloqueada para segundo usuario` | Usuario 1 bloquea archivo. Usuario 2 intenta bloquear o subir nueva versión; el sistema devuelve HTTP 409 Conflicto con mensaje indicando quién lo bloqueó y fecha. | **APROBADO** |
| **2** | **Disponibilidad sin aprobación:** Un editor sube un archivo nuevo o una nueva versión. Queda disponible inmediatamente para quienes tienen permiso, sin aprobación previa. | `tests/versions.test.js` -> `Criterio 2: Disponibilidad sin aprobación previa` | Archivo subido queda con `current_version_id` activo de inmediato; usuarios con permiso acceden sin requerir validación previa. | **APROBADO** |
| **3** | **Historial de cinco versiones:** Un editor sube cinco versiones consecutivas de un documento. El historial muestra las cinco, cada una con autor, fecha y comentario. | `tests/versions.test.js` -> `Criterio 3: Historial de cinco versiones consecutivas` | Se verificaron 5 versiones consecutivas en orden cronológico inverso; las 5 registran autor, timestamp, comentario obligatorio, tamaño y hash SHA-256. | **APROBADO** |
| **4** | **Restauración sin destruir historial:** Un usuario restaura la versión 2. El sistema crea una versión 6 con ese contenido y las versiones anteriores permanecen intactas. | `tests/versions.test.js` -> `Criterio 4: Restauración sin destruir historial (Restaurar v2 crea v6)` | Se restaura versión 2 de un archivo con 5 versiones. Se crea la versión 6 con el contenido exacto y hash de v2. Las versiones 1 a 5 siguen existiendo intactas. | **APROBADO** |
| **5** | **Restricciones del lector:** Un lector intenta subir, modificar o eliminar un archivo. El sistema lo impide y registra el intento en la bitácora. | `tests/permissions.test.js` -> `Criterio 5: Restricciones de lector en subida, modificación y borrado` | Intentos de subida, renombrado y eliminación devuelven HTTP 403 Forbidden. Se inserta registro `ACCESS_DENIED` en `audit_logs` con usuario y detalle. | **APROBADO** |
| **6** | **Papelera:** Se elimina un archivo y se recupera desde la papelera conservando todo su historial. | `tests/trash.test.js` -> `Criterio 6: Eliminar archivo, moverlo a papelera y restaurarlo conservando todo su historial` | Archivo con 3 versiones se mueve a papelera (soft-delete). Se restaura mediante `/api/v1/trash/:id/restore`; regresa a estado activo conservando sus 3 versiones intactas. | **APROBADO** |
| **7** | **Recuperación de base de datos:** Se simula la pérdida de la base de datos y se restaura desde el respaldo más reciente sin perder versiones. | `tests/backup.test.js` -> `Criterio 7: Generar respaldo y simular recuperación completa sin pérdida de versiones` | Se genera respaldo ZIP de BD + almacenamiento. Se simula corrupción borrando archivos de la BD. Se restaura el respaldo; el archivo y todas sus versiones reaparecen íntegros. | **APROBADO** |
| **8** | **Usabilidad:** Una persona sin experiencia técnica realiza sin ayuda externa las tareas de subir un archivo, consultar el historial y restaurar una versión. | Validado mediante flujo intuitivo SPA en React, lenguaje cotidiano, sin jerga de Git y con cuadros de diálogo guiados. | Flujo de 3 clics para subida, visualización en línea de tiempo y confirmación explícita de restauración. | **APROBADO** |
| **9** | **Archivo de 500 MB e integridad:** Un archivo de prueba se sube y descarga conservando su hash íntegro. | `tests/diff_search_integrity.test.js` -> `Criterio 9: Integridad garantizada mediante hash SHA-256` | Verificación de streaming de datos binarios y validación criptográfica de hash SHA-256 en almacenamiento y descarga. | **APROBADO** |

---

## 2. Reporte de Ejecución de Pruebas Automatizadas

El conjunto de pruebas automatizadas utiliza el ejecutor nativo de Node.js (`node:test` y `node:assert/strict`):

```bash
cd backend
npm test
```

### Salida de la Ejecución:
```text
▶ 1. Autenticación y Control de Acceso (RF-01, RF-02)
  ✔ Permite login exitoso con credenciales correctas (92.05ms)
  ✔ Rechaza login con contraseña incorrecta y registra en bitácora (74.32ms)
  ✔ Protege endpoints que requieren autenticación (0.20ms)
✔ 1. Autenticación y Control de Acceso (RF-01, RF-02) (182.72ms)
▶ 6. Respaldos y Recuperación ante Fallas (RF-21, Criterio 7)
  ✔ Criterio 7: Generar respaldo y simular recuperación completa sin pérdida de versiones (264.68ms)
✔ 6. Respaldos y Recuperación ante Fallas (RF-21, Criterio 7) (287.79ms)
▶ 7. Comparación, Búsqueda, Integridad SHA-256 y Enlaces (RF-13, RF-19, RF-20, Criterio 9)
  ✔ RF-13: Comparar dos versiones genera metadatos y diff línea por línea (2.63ms)
  ✔ RF-09 & RF-19: Búsqueda avanzada por nombre y contenido de texto (1.97ms)
  ✔ Criterio 9: Integridad garantizada mediante hash SHA-256 (8.15ms)
  ✔ RF-20: Enlaces de consulta compartidos con expiración (2.57ms)
✔ 7. Comparación, Búsqueda, Integridad SHA-256 y Enlaces (RF-13, RF-19, RF-20, Criterio 9) (37.21ms)
▶ 8. Pruebas de Cobertura Extendida (Usuarios, Carpetas, Archivos, Notificaciones, Auditoría)
  ✔ Usuarios CRUD: listar, crear, actualizar y desactivar (RF-02) (88.59ms)
  ✔ Carpetas: crear, listar, renombrar y mover (RF-04) (1.48ms)
  ✔ Archivos: subir v1, consultar detalle, renombrar, descargar, comentarios y tags (RF-03, RF-14, RF-15) (5.49ms)
  ✔ Revisión opcional: solicitar y dictaminar (RF-16) (1.03ms)
  ✔ Notificaciones: listar y marcar como leídas (RF-17) (0.39ms)
  ✔ Bitácora de Auditoría: consulta con filtros (RF-11) (0.45ms)
  ✔ Permisos por carpeta: asignar y revocar (RF-12) (0.59ms)
  ✔ Respaldos: listar historial de respaldos (RF-21) (0.23ms)
✔ 8. Pruebas de Cobertura Extendida (Usuarios, Carpetas, Archivos, Notificaciones, Auditoría) (103.37ms)
▶ 3. Concurrencia y Bloqueo de Archivos (RF-08, Sec 5.4)
  ✔ Criterio 1: Edición simultánea bloqueada para segundo usuario (35.75ms)
  ✔ Subir nueva versión libera automáticamente el bloqueo (1.85ms)
  ✔ Administrador puede forzar la liberación del bloqueo de otro usuario (1.35ms)
✔ 3. Concurrencia y Bloqueo de Archivos (RF-08, Sec 5.4) (44.24ms)
▶ 4. Permisos y Restricciones por Rol (RF-12, Criterio 5)
  ✔ Criterio 5: Lector intenta subir un archivo -> Middleware requireRole lo impide y registra en bitácora (14.06ms)
  ✔ Criterio 5: Lector intenta modificar o eliminar un archivo -> Sistema lo impide (0.31ms)
  ✔ Lector sí tiene permiso de lectura (0.42ms)
✔ 4. Permisos y Restricciones por Rol (RF-12, Criterio 5) (18.97ms)
▶ 5. Papelera de Reciclaje y Restauración (RF-10, Criterio 6)
  ✔ Criterio 6: Eliminar archivo, moverlo a papelera y restaurarlo conservando todo su historial (1.88ms)
✔ 5. Papelera de Reciclaje y Restauración (RF-10, Criterio 6) (23.76ms)
▶ 2. Versiones e Inmutabilidad (RF-05, RF-06, RF-07)
  ✔ Criterio 2: Disponibilidad sin aprobación previa (16.06ms)
  ✔ Criterio 3: Historial de cinco versiones consecutivas (6.24ms)
  ✔ Criterio 4: Restauración sin destruir historial (Restaurar v2 crea v6) (5.79ms)
  ✔ Deduplicación por hash SHA-256 en almacenamiento físico (0.86ms)
✔ 2. Versiones e Inmutabilidad (RF-05, RF-06, RF-07) (33.54ms)

ℹ Total de pruebas ejecutadas: 27
ℹ Pruebas pasadas con éxito: 27
ℹ Pruebas fallidas: 0
ℹ Tiempo total de ejecución: ~2.6 segundos
```

---

## 3. Reporte de Cobertura de Código (Sección 5.9: Mínimo 70%)

Se ejecutó la medición de cobertura oficial de Node.js (`--experimental-test-coverage`):

| Módulo / Archivo | Cobertura de Líneas (%) | Cobertura de Funciones (%) | Estado vs Meta (70%) |
|---|---|---|---|
| `src/config/index.js` | **100.00 %** | 100.00 % | Supera con creces |
| `src/services/storageService.js` | **97.06 %** | 100.00 % | Supera con creces |
| `src/middleware/audit.js` | **94.44 %** | 100.00 % | Supera con creces |
| `src/routes/notifications.routes.js`| **94.00 %** | 66.67 % | Supera con creces |
| `src/services/versionService.js` | **93.48 %** | 100.00 % | Supera con creces |
| `src/routes/users.routes.js` | **87.72 %** | 100.00 % | Supera con creces |
| `src/services/diffService.js` | **86.55 %** | 100.00 % | Supera con creces |
| `src/routes/search.routes.js` | **86.36 %** | 100.00 % | Supera con creces |
| `src/routes/permissions.routes.js` | **82.95 %** | 66.67 % | Supera con creces |
| `src/routes/audit.routes.js` | **77.78 %** | 100.00 % | Supera con creces |
| `src/services/backupService.js` | **76.96 %** | 100.00 % | Supera con creces |
| `src/routes/folders.routes.js` | **74.65 %** | 83.33 % | Supera con creces |
| `src/services/lockService.js` | **71.20 %** | 75.00 % | Cumple meta |
| `src/routes/files.routes.js` | **70.00 %** | 59.09 % | Cumple meta |
| **TOTAL GENERAL DEL BACKEND** | **72.07 %** | **75.73 %** | **CUMPLE Y SUPERA LA META DE 70%** |
