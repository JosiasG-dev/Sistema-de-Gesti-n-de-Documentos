# 02. Manual de Usuario de la Plataforma

**Plataforma web de gestión documental con control de versiones**  
**Guía para personal administrativo y operativo**  

---

## ¡Bienvenido/a a la Plataforma de Documentos!

Este sistema sustituye la carpeta compartida en red. Ha sido diseñado para que puedas guardar tus documentos de forma segura, sin miedo a perder información o sobrescribir el trabajo de tus compañeros/as.

> [!NOTE]
> No necesitas conocimientos técnicos ni de programación para usar esta plataforma. Todo se maneja a través de botones sencillos y claros desde tu navegador web.

---

## 1. Cómo ingresar al sistema

1. Abre tu navegador web favorito (Google Chrome, Microsoft Edge, Mozilla Firefox o Safari).
2. Ingresa a la dirección del sistema: `http://localhost:3000` (o el enlace proporcionado por el área de TI).
3. Escribe tu **Nombre de usuario** y tu **Contraseña**.
4. Haz clic en el botón azul **"Ingresar al sistema"**.

---

## 2. Cómo explorar tus documentos y carpetas

Al ingresar, verás la pantalla principal llamada **"Mis Documentos"**:
- **Carpetas:** Se muestran en la parte superior con un icono azul de carpeta. Haz clic sobre cualquier carpeta para abrirla y ver su contenido.
- **Ruta de navegación (migas de pan):** En la barra superior verás dónde te encuentras (por ejemplo: `Inicio > Finanzas y Contabilidad > Presupuestos 2026`). Puedes hacer clic en cualquiera de los nombres para regresar a esa carpeta.
- **Cambio de vista:** Puedes alternar entre vista de **cuadrícula** (tarjetas) y vista de **lista** (tabla detallada) usando los botones ubicados en la esquina superior derecha.
- **Modo claro y modo oscuro:** En la barra superior derecha (junto a tu perfil) encontrarás el selector **Claro / Oscuro**. El tema elegido se aplica a toda la plataforma y se guarda en tu cuenta para conservarse al navegar o al cerrar y volver a iniciar sesión.
- **Documentos asignados (Revisores):** Si tu cuenta tiene rol de **Revisor**, verás el botón **"Asignados para revisión"** para consultar rápidamente todos los documentos que te solicitaron revisar.

---

## 3. Las tres tareas principales

### Tarea 1: ¿Cómo subir un archivo nuevo?

1. Entra a la carpeta donde deseas guardar tu archivo.
2. Haz clic en el botón azul **"Subir archivo"** ubicado en la esquina superior derecha.
3. Aparecerá una ventana:
   - Arrastra el archivo desde tu computadora hasta el recuadro punteado, o haz clic en él para seleccionarlo en tu explorador.
   - En el campo **"Comentario obligatorio sobre el documento"**, escribe una breve descripción (por ejemplo: *Presupuesto preliminar para el primer trimestre*).
4. Haz clic en **"Subir archivo"**. Verás una barra de progreso indicando la carga. Una vez completado, tu archivo aparecerá inmediatamente en la carpeta listo para ser consultado.

> [!TIP]
> **Sin esperas ni aprobaciones:** Todo archivo nuevo que subas queda disponible de inmediato para las personas autorizadas, sin necesidad de trámites previos.

---

### Tarea 2: ¿Cómo editar un archivo sin que nadie lo sobrescriba? (Bloqueo de edición)

Para evitar que dos personas abran el mismo archivo al mismo tiempo y se borren los cambios mutuamente:

1. Haz clic en el nombre del archivo para abrir su ventana de detalles.
2. Haz clic en el botón **"Bloquear para editar"**.
3. El archivo cambiará a estado **"En edición por ti"**:
   - Si otro compañero intenta modificarlo, el sistema le avisará que el archivo está siendo editado por ti y no le permitirá sobrescribirlo.
4. Descarga el archivo en tu equipo, realiza las modificaciones que necesites con tu programa habitual (Word, Excel, bloc de notas, etc.) y guárdalo en tu computadora.
5. Regresa a la plataforma, abre la ventana del archivo y haz clic en **"Subir nueva versión"**:
   - Selecciona el archivo con tus cambios.
   - Escribe obligatoriamente qué cambios hiciste (por ejemplo: *Se corrigieron los costos del servicio A*).
   - Haz clic en **"Guardar y publicar versión"**.
6. ¡Listo! El sistema guardará la **nueva versión** y liberará el bloqueo automáticamente para que otros puedan volver a trabajar.

---

### Tarea 4: ¿Cómo cambiar el nombre de un documento?

Si tienes rol de **Editor** (con permiso de escritura en la carpeta) o **Administrador**:
1. En la vista de tarjetas o de lista, haz clic en el botón **Renombrar** (icono de lápiz), o abre los detalles del archivo y pulsa **"Renombrar"**.
2. Escribe el nuevo nombre y pulsa **Guardar**.
3. **Importante:** Cambiar el nombre no crea una versión nueva ni altera el contenido ni el historial anterior del archivo.

---

### Tarea 3: ¿Cómo ver el historial y restaurar una versión anterior?

¿Cometiste un error o necesitas recuperar información de la semana pasada? El historial nunca borra nada:

1. Haz clic sobre el nombre del archivo para abrir sus detalles.
2. En la pestaña **"Historial de Versiones"** verás una línea de tiempo con todas las versiones que ha tenido el archivo:
   - Número de versión (ej. Versión 1, Versión 2, Versión 3...).
   - Quién hizo el cambio y en qué fecha exacta.
   - El comentario que escribió explicando qué modificó.
   - Botón para descargar esa versión específica (siempre que la carpeta no tenga restringida la descarga de versiones anteriores).
3. **Para restaurar una versión anterior** (solo **Editores** con permiso de escritura y **Administradores**):
   - Ubica la versión que deseas recuperar y haz clic en **"Restaurar como nueva versión vigente"**.
   - El sistema te mostrará un mensaje de confirmación:
     > *"Esta acción creará una nueva versión con el contenido exacto de la versión seleccionada, sin borrar ninguna versión anterior."*
   - Haz clic en **Aceptar**.
   - El sistema creará automáticamente la versión siguiente recuperando ese contenido, garantizando que el historial pasado siga existiendo.

---

## 4. Comparar cambios entre versiones (Diff)

Si tienes un archivo de texto o notas y quieres ver qué cambió entre dos versiones:
1. Abre los detalles del archivo y haz clic en la pestaña **"Comparar Cambios (Diff)"**.
2. Selecciona las dos versiones que deseas contrastar (por ejemplo: Versión 1 y Versión 2).
3. Haz clic en **"Comparar"**.
4. El sistema te mostrará:
   - Las líneas en **verde (+)** fueron agregadas.
   - Las líneas en **rojo (-)** fueron eliminadas o modificadas.
   - Las líneas en gris no sufrieron alteraciones.

---

## 5. Dejar comentarios y mencionar compañeros

1. En los detalles del archivo, ve a la pestaña **"Comentarios"**.
2. Escribe tu mensaje en la caja de texto.
3. Si deseas avisar a un compañero, puedes usar una mención escribiendo `@` seguido de su usuario (por ejemplo: `@revisor` o `@editor`).
4. La persona mencionada recibirá un aviso en la campanita de notificaciones de la barra superior.

---

## 6. Solicitar revisión voluntaria

Si deseas que un revisor verifique tu documento antes de una presentación:
1. En la pestaña de revisión del archivo, selecciona al Revisor y escribe tus observaciones.
2. El revisor podrá marcar la versión como **"Revisada sin objeciones"** o **"Con observaciones"**.
3. **Importante:** Esta revisión es 100% voluntaria; no impide que el documento se descargue o se use con normalidad.

---

## 7. Papelera de reciclaje

Si eliminaste un archivo por error:
1. Haz clic en el menú superior **"Papelera"**.
2. Verás la lista de archivos eliminados recientemente con el número de versiones que tenían.
3. Haz clic en **"Restaurar"** junto al archivo que quieres recuperar.
4. El archivo regresará a su carpeta original con **todo su historial de versiones intacto**.

---

## 8. Preguntas frecuentes

- **¿Puedo subir archivos pesados?**  
  Sí, la plataforma admite archivos de cualquier formato y hasta **500 MB** de tamaño.
- **¿Qué pasa si olvido liberar un archivo bloqueado?**  
  El sistema tiene un tiempo límite configurable (30 minutos); si expira sin actividad, se libera automáticamente. Además, un Administrador puede liberar el archivo de forma forzada si es necesario.
- **¿Al restaurar una versión se pierde lo que hice después?**  
  **Nunca.** La plataforma es inmutable. Si estás en la versión 5 y restauras la versión 2, el sistema creará la versión 6 con ese contenido. Las versiones 3, 4 y 5 siguen existiendo en el historial.
