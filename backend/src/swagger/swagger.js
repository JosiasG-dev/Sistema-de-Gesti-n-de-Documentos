const jsonBody = schema => ({
  required: true,
  content: { 'application/json': { schema } }
});

const pathId = name => ({
  name,
  in: 'path',
  required: true,
  schema: { type: 'integer', minimum: 1 }
});

const query = (name, description, schema = { type: 'string' }) => ({
  name,
  in: 'query',
  required: false,
  description,
  schema
});

const responseContent = schema => ({
  description: 'Respuesta correcta.',
  content: { 'application/json': { schema } }
});

const errorResponses = {
  400: { description: 'La solicitud contiene datos no válidos.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
  401: { description: 'Se requiere una sesión válida.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
  403: { description: 'No tiene permiso para realizar esta acción.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
  404: { description: 'No se encontró el recurso solicitado.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
  409: { description: 'La solicitud entra en conflicto con el estado actual.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
  410: { description: 'El enlace compartido venció.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
  413: { description: 'El archivo supera el tamaño máximo configurado.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
  415: { description: 'El tipo de archivo no está permitido o no coincide con su contenido.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
  500: { description: 'Ocurrió un error inesperado.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } }
};

function operation(tag, summary, {
  status = 200,
  additionalSuccessStatuses = [],
  parameters = [],
  body,
  bodyType = 'application/json',
  security = true,
  responseSchema = { $ref: '#/components/schemas/JsonResponse' },
  description
} = {}) {
  const successResponse = bodyType === 'application/octet-stream'
    ? {
        description: 'Contenido del archivo.',
        content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } }
      }
    : responseContent(responseSchema);
  const responses = {
    [status]: successResponse,
    ...Object.fromEntries(additionalSuccessStatuses.map(code => [code, successResponse])),
    ...errorResponses
  };
  const result = {
    tags: [tag],
    summary,
    operationId: `${summary.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${status}`,
    ...(description ? { description } : {}),
    parameters,
    responses
  };
  if (!security) result.security = [];
  if (body) result.requestBody = bodyType === 'multipart/form-data'
    ? { required: true, content: { [bodyType]: { schema: body } } }
    : jsonBody(body);
  return result;
}

const id = pathId('id');
const fileId = pathId('fileId');
const versionNum = pathId('versionNum');
const reviewId = pathId('reviewId');
const permissionId = pathId('id');
const folderId = pathId('folderId');
const token = { name: 'token', in: 'path', required: true, schema: { type: 'string' } };
const multipartFile = properties => ({
  type: 'object',
  required: ['file', 'comment'],
  properties: {
    file: { type: 'string', format: 'binary' },
    comment: { type: 'string', minLength: 1 },
    ...properties
  }
});
const idAndVersion = [id, versionNum];
const paths = {
  '/health': {
    get: operation('Estado del servicio', 'Consultar estado del servicio', {
      security: false,
      responseSchema: {
        type: 'object',
        properties: {
          status: { type: 'string', example: 'UP' },
          timestamp: { type: 'string', format: 'date-time' },
          service: { type: 'string' }
        }
      }
    })
  },
  '/swagger.json': {
    get: operation('Documentación', 'Consultar este documento OpenAPI', {
      security: false,
      responseSchema: { type: 'object', description: 'Documento OpenAPI 3.0.' }
    })
  },
  '/auth/login': {
    post: operation('Autenticación', 'Iniciar sesión', {
      status: 200,
      security: false,
      body: { $ref: '#/components/schemas/LoginRequest' },
      responseSchema: {
        type: 'object',
        properties: {
          token: { type: 'string' },
          user: { $ref: '#/components/schemas/User' }
        }
      }
    })
  },
  '/auth/me': {
    get: operation('Autenticación', 'Consultar la sesión actual', {
      responseSchema: { type: 'object', properties: { user: { $ref: '#/components/schemas/User' } } }
    })
  },
  '/auth/logout': {
    post: operation('Autenticación', 'Cerrar sesión y revocar el acceso', { status: 200 })
  },
  '/auth/preferences': {
    put: operation('Autenticación', 'Guardar preferencia de tema claro u oscuro del usuario', {
      body: {
        type: 'object',
        required: ['theme_preference'],
        properties: { theme_preference: { type: 'string', enum: ['light', 'dark'] } }
      }
    })
  },
  '/users/directory': {
    get: operation('Usuarios', 'Consultar el directorio de personas activas')
  },
  '/users/reviewers': {
    get: operation('Usuarios', 'Consultar las personas revisoras activas')
  },
  '/users': {
    get: operation('Usuarios', 'Listar usuarios (solo administración)', {
      parameters: [
        query('q', 'Texto de búsqueda por nombre, usuario o correo.'),
        query('role', 'Filtrar por rol.', { type: 'string', enum: ['admin', 'editor', 'reviewer', 'reader'] }),
        query('is_active', 'Filtrar por estado activo (1 o 0).', { type: 'string', enum: ['0', '1'] })
      ]
    }),
    post: operation('Usuarios', 'Crear un usuario', {
      status: 201,
      body: { $ref: '#/components/schemas/CreateUserRequest' },
      responseSchema: { type: 'object', properties: { message: { type: 'string' }, user: { $ref: '#/components/schemas/User' } } }
    })
  },
  '/users/{id}': {
    put: operation('Usuarios', 'Actualizar un usuario', {
      parameters: [id],
      body: { $ref: '#/components/schemas/UpdateUserRequest' },
      responseSchema: { type: 'object', properties: { message: { type: 'string' }, user: { $ref: '#/components/schemas/User' } } }
    }),
    delete: operation('Usuarios', 'Desactivar un usuario', { parameters: [id] })
  },
  '/folders': {
    get: operation('Carpetas', 'Listar carpetas visibles', {
      parameters: [
        query('parent_id', 'Identificador de la carpeta superior; use null para la raíz.'),
        query('tree', 'Solicitar la lista jerárquica completa.', { type: 'boolean' })
      ]
    }),
    post: operation('Carpetas', 'Crear una carpeta', {
      status: 201,
      body: { $ref: '#/components/schemas/FolderRequest' },
      responseSchema: { type: 'object', properties: { message: { type: 'string' }, folder: { $ref: '#/components/schemas/Folder' } } }
    })
  },
  '/folders/{id}': {
    get: operation('Carpetas', 'Consultar una carpeta y su ruta', { parameters: [id] }),
    put: operation('Carpetas', 'Renombrar o mover una carpeta', {
      parameters: [id],
      body: { $ref: '#/components/schemas/FolderRequest' }
    }),
    delete: operation('Carpetas', 'Enviar una carpeta y su contenido a la papelera', { parameters: [id] })
  },
  '/files/assigned/reviews': {
    get: operation('Revisiones', 'Listar documentos asignados para revisión del usuario actual')
  },
  '/files': {
    get: operation('Archivos', 'Listar archivos de una carpeta', {
      parameters: [query('folder_id', 'Carpeta consultada; use null para la raíz.')]
    }),
    post: operation('Archivos', 'Subir un archivo nuevo', {
      status: 201,
      bodyType: 'multipart/form-data',
      body: multipartFile({
        folder_id: { type: 'integer', nullable: true },
        name: { type: 'string', description: 'Nombre visible opcional.' }
      }),
      responseSchema: { type: 'object', properties: { message: { type: 'string' }, file: { $ref: '#/components/schemas/File' } } }
    })
  },
  '/files/{id}': {
    get: operation('Archivos', 'Consultar los datos de un archivo', { parameters: [id] }),
    put: operation('Archivos', 'Renombrar o mover un archivo', {
      parameters: [id],
      body: { type: 'object', properties: { name: { type: 'string' }, folder_id: { type: 'integer', nullable: true } } }
    }),
    delete: operation('Archivos', 'Enviar un archivo a la papelera', { parameters: [id] })
  },
  '/files/{id}/download': {
    get: operation('Archivos', 'Descargar la versión vigente', { parameters: [id], bodyType: 'application/octet-stream' })
  },
  '/files/{id}/versions': {
    get: operation('Versiones', 'Consultar el historial completo', {
      parameters: [id],
      responseSchema: { type: 'object', properties: { versions: { type: 'array', items: { $ref: '#/components/schemas/Version' } } } }
    }),
    post: operation('Versiones', 'Publicar una versión nueva', {
      status: 201,
      parameters: [id],
      bodyType: 'multipart/form-data',
      body: multipartFile({}),
      responseSchema: { type: 'object', properties: { message: { type: 'string' }, version: { $ref: '#/components/schemas/Version' } } }
    })
  },
  '/files/{id}/versions/{versionNum}/download': {
    get: operation('Versiones', 'Descargar una versión específica', { parameters: idAndVersion, bodyType: 'application/octet-stream' })
  },
  '/files/{id}/versions/{versionNum}/restore': {
    post: operation('Versiones', 'Restaurar una versión como una versión nueva', {
      parameters: idAndVersion,
      body: { type: 'object', properties: { reason: { type: 'string' } } },
      responseSchema: { type: 'object', properties: { fileId: { type: 'integer' }, newVersionNumber: { type: 'integer' }, restoredFromVersion: { type: 'integer' }, message: { type: 'string' } } }
    })
  },
  '/files/{id}/lock': {
    post: operation('Bloqueos', 'Bloquear un archivo para editarlo', { parameters: [id] })
  },
  '/files/{id}/unlock': {
    post: operation('Bloqueos', 'Liberar un bloqueo', {
      parameters: [id],
      body: { type: 'object', properties: { force: { type: 'boolean', description: 'Solo administración puede forzar la liberación.' } } }
    })
  },
  '/files/{id}/diff': {
    get: operation('Versiones', 'Comparar dos versiones', {
      parameters: [
        id,
        query('vA', 'Número de la primera versión.', { type: 'integer', minimum: 1 }),
        query('vB', 'Número de la segunda versión.', { type: 'integer', minimum: 1 })
      ]
    })
  },
  '/files/{id}/preview': {
    get: operation('Archivos', 'Abrir una vista previa de PDF o imagen', { parameters: [id], bodyType: 'application/octet-stream' })
  },
  '/files/{id}/comments': {
    get: operation('Comentarios', 'Listar comentarios del archivo', { parameters: [id] }),
    post: operation('Comentarios', 'Agregar un comentario a un archivo o versión', {
      status: 201,
      parameters: [id],
      body: { type: 'object', required: ['text'], properties: { text: { type: 'string', minLength: 1 }, version_id: { type: 'integer', nullable: true } } }
    })
  },
  '/files/{id}/reviews': {
    get: operation('Revisiones', 'Consultar solicitudes y dictámenes', { parameters: [id] }),
    post: operation('Revisiones', 'Solicitar una revisión voluntaria', {
      status: 201,
      parameters: [id],
      body: { type: 'object', required: ['reviewer_id'], properties: { reviewer_id: { type: 'integer' }, observations: { type: 'string' } } }
    })
  },
  '/files/{id}/reviews/{reviewId}': {
    put: operation('Revisiones', 'Registrar el dictamen de una revisión asignada', {
      parameters: [id, reviewId],
      body: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['reviewed', 'changes_requested'] }, observations: { type: 'string' } } }
    })
  },
  '/files/{id}/follow': {
    post: operation('Notificaciones', 'Seguir los cambios de un archivo', { parameters: [id] }),
    delete: operation('Notificaciones', 'Dejar de seguir un archivo', { parameters: [id] })
  },
  '/files/{id}/share': {
    post: operation('Enlaces compartidos', 'Crear un enlace de consulta con vencimiento', {
      parameters: [id],
      body: { type: 'object', properties: { hours: { type: 'integer', minimum: 1, default: 24 } } },
      responseSchema: { type: 'object', properties: { token: { type: 'string' }, expiresAt: { type: 'string', format: 'date-time' }, shareUrl: { type: 'string' } } }
    })
  },
  '/search': {
    get: operation('Búsqueda', 'Buscar archivos por datos y contenido', {
      parameters: [
        query('q', 'Texto para buscar en nombres, comentarios y contenido.'),
        query('extension', 'Extensión del archivo.'),
        query('author', 'Nombre o cuenta de quien publicó la versión.'),
        query('date_from', 'Fecha inicial ISO 8601.', { type: 'string', format: 'date-time' }),
        query('date_to', 'Fecha final ISO 8601.', { type: 'string', format: 'date-time' }),
        query('tag', 'Nombre de una etiqueta.')
      ]
    })
  },
  '/trash': {
    get: operation('Papelera', 'Listar archivos y carpetas eliminados'),
    delete: operation('Papelera', 'Vaciar la papelera de forma permanente')
  },
  '/trash/{id}/restore': {
    post: operation('Papelera', 'Restaurar un archivo o carpeta con su historial', { parameters: [id] })
  },
  '/trash/{id}': {
    delete: operation('Papelera', 'Eliminar permanentemente un elemento de la papelera', { parameters: [id] })
  },
  '/permissions/user/{userId}': {
    get: operation('Permisos', 'Consultar permisos directos, por rol y efectivos de un usuario', {
      parameters: [pathId('userId')]
    })
  },
  '/permissions/folder/{folderId}': {
    get: operation('Permisos', 'Consultar accesos directos y heredados de una carpeta', { parameters: [folderId] })
  },
  '/permissions': {
    post: operation('Permisos', 'Asignar acceso a una persona o grupo', {
      status: 201,
      additionalSuccessStatuses: [200],
      body: { $ref: '#/components/schemas/PermissionRequest' }
    })
  },
  '/permissions/{id}': {
    put: operation('Permisos', 'Cambiar el nivel de acceso asignado', {
      parameters: [permissionId],
      body: {
        type: 'object',
        required: ['access_level'],
        properties: {
          access_level: { type: 'string', enum: ['read', 'write', 'admin'] },
          can_download_history: { type: 'boolean' }
        }
      }
    }),
    delete: operation('Permisos', 'Quitar un acceso asignado', { parameters: [permissionId] })
  },
  '/tags': {
    get: operation('Etiquetas', 'Listar etiquetas disponibles'),
    post: operation('Etiquetas', 'Crear una etiqueta', {
      status: 201,
      body: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, color: { type: 'string', example: '#3b82f6' } } }
    })
  },
  '/tags/{id}': {
    put: operation('Etiquetas', 'Renombrar una etiqueta', {
      parameters: [id],
      body: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, color: { type: 'string' } } }
    }),
    delete: operation('Etiquetas', 'Eliminar una etiqueta', { parameters: [id] })
  },
  '/tags/files/{fileId}/{tagId}': {
    post: operation('Etiquetas', 'Asignar una etiqueta a un archivo', { parameters: [fileId, pathId('tagId')] }),
    delete: operation('Etiquetas', 'Quitar una etiqueta de un archivo', { parameters: [fileId, pathId('tagId')] })
  },
  '/notifications': {
    get: operation('Notificaciones', 'Consultar notificaciones de la sesión')
  },
  '/notifications/{id}/read': {
    put: operation('Notificaciones', 'Marcar una notificación como leída', { parameters: [id] })
  },
  '/notifications/read-all': {
    put: operation('Notificaciones', 'Marcar todas las notificaciones como leídas')
  },
  '/shared/{token}': {
    get: operation('Enlaces compartidos', 'Consultar un archivo compartido con sesión y permisos', {
      parameters: [token],
      responseSchema: {
        type: 'object',
        properties: {
          fileId: { type: 'integer' }, token: { type: 'string' }, fileName: { type: 'string' },
          versionId: { type: 'integer' }, versionNumber: { type: 'integer' }, sizeBytes: { type: 'integer' },
          mimeType: { type: 'string' }, expiresAt: { type: 'string', format: 'date-time' },
          accessCount: { type: 'integer' }
        }
      }
    })
  },
  '/shared/{token}/download': {
    get: operation('Enlaces compartidos', 'Descargar el archivo compartido tras validar permisos', { parameters: [token], bodyType: 'application/octet-stream' })
  },
  '/audit': {
    get: operation('Auditoría', 'Consultar eventos de auditoría', {
      parameters: [
        query('action', 'Nombre de la acción registrada.'),
        query('user_id', 'Identificador de la persona.', { type: 'integer' }),
        query('date_from', 'Fecha inicial ISO 8601.', { type: 'string', format: 'date-time' }),
        query('date_to', 'Fecha final ISO 8601.', { type: 'string', format: 'date-time' }),
        query('q', 'Texto de búsqueda libre en la bitácora.'),
        query('limit', 'Cantidad máxima de eventos.', { type: 'integer', minimum: 1, maximum: 200 }),
        query('offset', 'Cantidad de eventos que se omiten.', { type: 'integer', minimum: 0 })
      ]
    })
  },
  '/system/config': {
    get: operation('Sistema', 'Consultar configuración operativa del sistema (solo administración)')
  },
  '/backups': {
    get: operation('Respaldos', 'Listar respaldos disponibles'),
    post: operation('Respaldos', 'Crear un respaldo sincronizado', { status: 201 })
  },
  '/backups/{id}/restore': {
    post: operation('Respaldos', 'Restaurar un respaldo sincronizado', { parameters: [id] })
  },
  '/backups/{id}/download': {
    get: operation('Respaldos', 'Descargar un respaldo', { parameters: [id], bodyType: 'application/octet-stream' })
  }
};

export const swaggerDocument = {
  openapi: '3.0.3',
  info: {
    title: 'Plataforma Web de Gestión Documental API',
    version: '1.0.0',
    description: 'API REST JSON versionada para usuarios, carpetas, archivos, versiones, permisos, colaboración, auditoría y recuperación.'
  },
  servers: [{ url: '/api/v1', description: 'API v1' }],
  tags: [
    { name: 'Autenticación' }, { name: 'Usuarios' }, { name: 'Carpetas' }, { name: 'Archivos' },
    { name: 'Versiones' }, { name: 'Bloqueos' }, { name: 'Permisos' }, { name: 'Comentarios' },
    { name: 'Revisiones' }, { name: 'Etiquetas' }, { name: 'Notificaciones' }, { name: 'Búsqueda' },
    { name: 'Enlaces compartidos' }, { name: 'Papelera' }, { name: 'Auditoría' }, { name: 'Respaldos' },
    { name: 'Estado del servicio' }, { name: 'Documentación' }, { name: 'Sistema' }
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Use el token de sesión obtenido al iniciar sesión.'
      }
    },
    schemas: {
      JsonResponse: { type: 'object', description: 'Contenido JSON de respuesta.', additionalProperties: true },
      ErrorResponse: {
        type: 'object',
        required: ['error'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              details: { type: 'object', nullable: true, additionalProperties: true }
            }
          }
        }
      },
      LoginRequest: {
        type: 'object', required: ['username', 'password'],
        properties: { username: { type: 'string' }, password: { type: 'string', format: 'password' } }
      },
      CreateUserRequest: {
        type: 'object', required: ['username', 'email', 'password', 'full_name', 'role'],
        properties: {
          username: { type: 'string' }, email: { type: 'string', format: 'email' },
          password: { type: 'string', format: 'password' }, full_name: { type: 'string' },
          role: { type: 'string', enum: ['admin', 'editor', 'reviewer', 'reader'] }
        }
      },
      UpdateUserRequest: {
        type: 'object',
        properties: {
          email: { type: 'string', format: 'email' }, password: { type: 'string', format: 'password' },
          full_name: { type: 'string' }, role: { type: 'string', enum: ['admin', 'editor', 'reviewer', 'reader'] },
          is_active: { type: 'boolean' }
        }
      },
      User: {
        type: 'object',
        properties: {
          id: { type: 'integer' }, username: { type: 'string' }, email: { type: 'string', format: 'email' },
          full_name: { type: 'string' }, role: { type: 'string', enum: ['admin', 'editor', 'reviewer', 'reader'] },
          is_active: { type: 'integer', enum: [0, 1] }
        }
      },
      FolderRequest: {
        type: 'object',
        properties: { name: { type: 'string' }, parent_id: { type: 'integer', nullable: true } }
      },
      Folder: {
        type: 'object',
        properties: { id: { type: 'integer' }, name: { type: 'string' }, parent_id: { type: 'integer', nullable: true }, owner_id: { type: 'integer', nullable: true } }
      },
      Version: {
        type: 'object',
        properties: {
          id: { type: 'integer' }, file_id: { type: 'integer' }, version_number: { type: 'integer' },
          author_id: { type: 'integer', nullable: true }, comment: { type: 'string' }, size_bytes: { type: 'integer' },
          sha256_hash: { type: 'string', pattern: '^[a-f0-9]{64}$' }, mime_type: { type: 'string' },
          extension: { type: 'string' }, created_at: { type: 'string', format: 'date-time' }
        }
      },
      File: {
        type: 'object',
        properties: {
          id: { type: 'integer' }, name: { type: 'string' }, folder_id: { type: 'integer', nullable: true },
          current_version_id: { type: 'integer', nullable: true }, is_locked: { type: 'integer' },
          locked_by: { type: 'integer', nullable: true }, locked_expires_at: { type: 'string', format: 'date-time', nullable: true },
          review_status: { type: 'string', enum: ['none', 'pending', 'reviewed', 'changes_requested'] },
          is_deleted: { type: 'integer', enum: [0, 1] }
        }
      },
      PermissionRequest: {
        type: 'object', required: ['folder_id', 'access_level'],
        properties: {
          folder_id: { type: 'integer' }, user_id: { type: 'integer', nullable: true },
          role: { type: 'string', enum: ['admin', 'editor', 'reviewer', 'reader'], nullable: true },
          access_level: { type: 'string', enum: ['read', 'write', 'admin'] },
          can_download_history: { type: 'boolean', default: true }
        }
      }
    }
  },
  security: [{ bearerAuth: [] }],
  paths
};
