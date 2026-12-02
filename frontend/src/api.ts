const BASE_URL = '/api/v1';

function getToken(): string | null {
  return localStorage.getItem('token');
}

export function setToken(token: string) {
  localStorage.setItem('token', token);
}

export function removeToken() {
  localStorage.removeItem('token');
}

function getFriendlyErrorMessage(data: any, fallback: string): string {
  const message = data.error?.message || data.message ||
    (typeof data.error === 'string' ? data.error : '');
  if (!message || /\b(commit|hash|checkout|blob|sha-?256|jwt(?:[_ -]?secret)?|token|sql|mime|http)\b|(?:HTTP[_ -]?|status(?: code)?\s*)[45]\d{2}\b|\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b/i.test(message)) {
    return fallback;
  }
  return message;
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers as Record<string, string> || {})
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${endpoint}`, {
      ...options,
      headers
    });
  } catch {
    throw new Error('No pudimos conectar con el servicio. Revisa tu conexión e inténtalo nuevamente.');
  }

  if (response.status === 401) {
    removeToken();
    let data: any = {};
    try {
      data = await response.json();
    } catch {}
    const error: any = new Error(getFriendlyErrorMessage(data, 'Tu sesión ya no está disponible. Inicia sesión nuevamente.'));
    error.status = 401;
    throw error;
  }

  let data: any = {};
  const contentType = response.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    data = await response.json();
  }

  if (!response.ok) {
    const errorMsg = getFriendlyErrorMessage(data, 'No se pudo completar la solicitud. Inténtalo nuevamente.');
    const error: any = new Error(errorMsg);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data as T;
}

function uploadWithProgress<T>(endpoint: string, formData: FormData, onProgress?: (percent: number) => void): Promise<T> {
  const token = getToken();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE_URL}${endpoint}`);
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = event => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.upload.onload = () => onProgress?.(100);
    xhr.addEventListener('load', () => {
      let data: any = {};
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        reject(new Error('El servidor no pudo completar la subida. Inténtalo nuevamente.'));
        return;
      }

      if (xhr.status === 401) removeToken();
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(getFriendlyErrorMessage(data, 'No se pudo subir el documento. Revisa tu conexión y vuelve a intentarlo.')));
        return;
      }
      resolve(data as T);
    });
    xhr.addEventListener('error', () => reject(new Error('No se pudo enviar el archivo. Revisa tu conexión e inténtalo otra vez.')));
    xhr.addEventListener('abort', () => reject(new Error('La subida se canceló antes de terminar.')));
    xhr.send(formData);
  });
}

async function fetchAuthenticatedBlob(endpoint: string): Promise<string> {
  const token = getToken();
  if (!token) throw new Error('Inicie sesión para consultar este archivo.');
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${endpoint}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'XMLHttpRequest'
      }
    });
  } catch {
    throw new Error('No pudimos conectar con el servicio. Revisa tu conexión e inténtalo nuevamente.');
  }
  if (response.status === 401) {
    removeToken();
  }
  if (!response.ok) {
    let data: any = {};
    try { data = await response.json(); } catch {}
    throw new Error(getFriendlyErrorMessage(data, 'No se pudo abrir el documento. Revisa tu conexión e inténtalo nuevamente.'));
  }
  return URL.createObjectURL(await response.blob());
}

function downloadObjectUrl(objectUrl: string, filename: string) {
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

function cleanParams(params: Record<string, any> = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value) !== '') {
      search.set(key, String(value));
    }
  }
  return search.toString();
}

export const api = {
  auth: {
    login: (username: string, password: string) => {
      removeToken();
      return request<{ token: string; user: any }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
    },
    me: () => {
      const token = getToken();
      if (!token) {
        return Promise.reject(new Error('No hay sesión iniciada'));
      }
      return request<{ user: any }>('/auth/me');
    },
    logout: () => request<{ message: string }>('/auth/logout', { method: 'POST' }),
    updatePreferences: (theme_preference: 'light' | 'dark') =>
      request<{ message: string; themePreference: 'light' | 'dark' }>('/auth/preferences', {
        method: 'PUT',
        body: JSON.stringify({ theme_preference })
      })
  },
  folders: {
    list: (parentId: number | null = null, tree = false) =>
      request<{ folders: any[] }>(`/folders?parent_id=${parentId ?? 'null'}&tree=${tree}`),
    get: (id: number) => request<{ folder: any; breadcrumbs: any[] }>(`/folders/${id}`),
    create: (name: string, parent_id: number | null = null) =>
      request<{ folder: any; message: string }>('/folders', {
        method: 'POST',
        body: JSON.stringify({ name, parent_id })
      }),
    update: (id: number, name: string, parent_id?: number | null) =>
      request<{ folder: any; message: string }>(`/folders/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name, parent_id })
      }),
    delete: (id: number) =>
      request<{ message: string }>(`/folders/${id}`, { method: 'DELETE' })
  },
  files: {
    list: (folderId: number | null = null) =>
      request<{ files: any[] }>(`/files?folder_id=${folderId ?? 'null'}`),
    assignedReviews: () =>
      request<{ files: any[] }>('/files/assigned/reviews'),
    get: (id: number) => request<{ file: any }>(`/files/${id}`),
    upload: (formData: FormData, onProgress?: (percent: number) => void) =>
      uploadWithProgress<{ message: string; file: any }>('/files', formData, onProgress),
    update: (id: number, data: { name?: string; folder_id?: number | null }) =>
      request<{ message: string; file: any }>(`/files/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      }),
    delete: (id: number) =>
      request<{ message: string }>(`/files/${id}`, { method: 'DELETE' }),
    async downloadCurrent(id: number, filename: string) {
      downloadObjectUrl(await fetchAuthenticatedBlob(`/files/${id}/download`), filename);
    },
    async downloadVersion(id: number, vNum: number, filename: string) {
      downloadObjectUrl(await fetchAuthenticatedBlob(`/files/${id}/versions/${vNum}/download`), filename);
    },
    previewUrl: (id: number) => fetchAuthenticatedBlob(`/files/${id}/preview`),
    getVersions: (id: number) =>
      request<{ versions: any[] }>(`/files/${id}/versions`),
    uploadNewVersion: (id: number, formData: FormData, onProgress?: (percent: number) => void) =>
      uploadWithProgress<{ message: string; version: any }>(`/files/${id}/versions`, formData, onProgress),
    restoreVersion: (id: number, versionNum: number, reason?: string) =>
      request<any>(`/files/${id}/versions/${versionNum}/restore`, {
        method: 'POST',
        body: JSON.stringify({ reason })
      }),
    lock: (id: number) =>
      request<any>(`/files/${id}/lock`, { method: 'POST' }),
    unlock: (id: number, force = false) =>
      request<any>(`/files/${id}/unlock`, {
        method: 'POST',
        body: JSON.stringify({ force })
      }),
    diff: (id: number, vA: number, vB: number) =>
      request<any>(`/files/${id}/diff?vA=${vA}&vB=${vB}`),
    getComments: (id: number) =>
      request<{ comments: any[] }>(`/files/${id}/comments`),
    addComment: (id: number, text: string, version_id?: number) =>
      request<any>(`/files/${id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text, version_id })
      }),
    requestReview: (id: number, reviewer_id: number, observations?: string) =>
      request<any>(`/files/${id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ reviewer_id, observations })
      }),
    submitReview: (id: number, reviewId: number, status: string, observations?: string) =>
      request<any>(`/files/${id}/reviews/${reviewId}`, {
        method: 'PUT',
        body: JSON.stringify({ status, observations })
      }),
    getReviews: (id: number) => request<{ reviews: any[] }>(`/files/${id}/reviews`),
    follow: (id: number) => request<any>(`/files/${id}/follow`, { method: 'POST' }),
    unfollow: (id: number) => request<any>(`/files/${id}/follow`, { method: 'DELETE' }),
    createShareLink: (id: number, hours = 24) =>
      request<{ token: string; shareUrl: string; expiresAt: string }>(`/files/${id}/share`, {
        method: 'POST',
        body: JSON.stringify({ hours })
      })
  },
  shared: {
    get: (token: string) =>
      request<any>(`/shared/${encodeURIComponent(token)}`),
    previewUrl: (token: string) =>
      fetchAuthenticatedBlob(`/shared/${encodeURIComponent(token)}/download`),
    async download(token: string, filename: string) {
      downloadObjectUrl(await fetchAuthenticatedBlob(`/shared/${encodeURIComponent(token)}/download`), filename);
    }
  },
  search: (params: { q?: string; extension?: string; author?: string; tag?: string; date_from?: string; date_to?: string }) => {
    const qs = cleanParams(params);
    return request<{ total: number; durationMs: number; results: any[] }>(`/search?${qs}`);
  },
  trash: {
    list: () => request<{ trash: any[] }>('/trash'),
    restore: (id: number) => request<{ message: string }>(`/trash/${id}/restore`, { method: 'POST' }),
    purge: (id: number) => request<{ message: string }>(`/trash/${id}`, { method: 'DELETE' }),
    empty: () => request<{ message: string }>('/trash', { method: 'DELETE' })
  },
  users: {
    list: (params?: { q?: string; role?: string; is_active?: string }) => {
      const qs = cleanParams(params || {});
      return request<{ users: any[] }>(`/users${qs ? `?${qs}` : ''}`);
    },
    directory: () => request<{ users: any[] }>('/users/directory'),
    reviewers: () => request<{ reviewers: any[] }>('/users/reviewers'),
    create: (data: any) => request<{ user: any; message: string }>('/users', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: number, data: any) => request<{ user: any; message: string }>(`/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    deactivate: (id: number) => request<{ message: string }>(`/users/${id}`, { method: 'DELETE' })
  },
  permissions: {
    getFolder: (folderId: number) => request<{ folder: any; permissions: any[] }>(`/permissions/folder/${folderId}`),
    getUser: (userId: number) => request<{ user: any; explicitGrants: any[]; effectiveFolders: any[] }>(`/permissions/user/${userId}`),
    assign: (data: any) => request<{ message: string; permissionId: number }>('/permissions', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: number, access_level: string, can_download_history?: boolean) =>
      request<any>(`/permissions/${id}`, { method: 'PUT', body: JSON.stringify({ access_level, can_download_history }) }),
    revoke: (id: number) => request<{ message: string }>(`/permissions/${id}`, { method: 'DELETE' })
  },
  tags: {
    list: () => request<{ tags: any[] }>('/tags'),
    create: (data: { name: string; color?: string }) => request<{ tag: any }>('/tags', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: number, data: { name: string; color?: string }) => request<{ tag: any }>(`/tags/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: number) => request<any>(`/tags/${id}`, { method: 'DELETE' }),
    assign: (fileId: number, tagId: number) => request<any>(`/tags/files/${fileId}/${tagId}`, { method: 'POST' }),
    unassign: (fileId: number, tagId: number) => request<any>(`/tags/files/${fileId}/${tagId}`, { method: 'DELETE' })
  },
  audit: {
    list: (params: { action?: string; user_id?: string | number; date_from?: string; date_to?: string; q?: string; limit?: number; offset?: number }) => {
      const qs = cleanParams(params);
      return request<{ total: number; limit: number; offset: number; actions: string[]; logs: any[] }>(`/audit?${qs}`);
    }
  },
  backups: {
    list: () => request<{ backups: any[] }>('/backups'),
    create: () => request<{ backup: any; message: string }>('/backups', { method: 'POST' }),
    restore: (id: number) => request<{ message: string }>(`/backups/${id}/restore`, { method: 'POST' }),
    async download(id: number, filename: string) {
      downloadObjectUrl(await fetchAuthenticatedBlob(`/backups/${id}/download`), filename);
    }
  },
  notifications: {
    list: () => request<{ notifications: any[]; unreadCount: number }>('/notifications'),
    markAsRead: (id: number) => request<any>(`/notifications/${id}/read`, { method: 'PUT' }),
    markAllAsRead: () => request<any>('/notifications/read-all', { method: 'PUT' })
  },
  system: {
    config: () => request<{ configuration: any; summary: any }>('/system/config')
  }
};
