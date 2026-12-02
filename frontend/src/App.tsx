import React, { useState, useEffect } from 'react';
import { api, setToken, removeToken } from './api';
import { User, Folder, FileItem, NotificationItem } from './types';
import { 
  Folder as FolderIcon, FileText, Upload, Plus, Search, Grid, List, 
  Lock, Unlock, History, ArrowLeft, Trash2, Shield, Bell, CheckCircle, 
  AlertCircle, Download, Share2, Tag as TagIcon, Eye, RefreshCw, X, MessageSquare, Check, HelpCircle
} from 'lucide-react';

export default function App() {
  const sharedToken = window.location.pathname.match(/^\/shared\/([^/]+)\/?$/)?.[1] || null;
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [currentView, setCurrentView] = useState<'explorer' | 'trash' | 'admin'>('explorer');
  const [adminTab, setAdminTab] = useState<'users' | 'permissions' | 'audit' | 'backups'>('users');
  
  // Explorer state
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  const [currentFolder, setCurrentFolder] = useState<any>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<any[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [tagCatalog, setTagCatalog] = useState<any[]>([]);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchTag, setSearchTag] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [notificationMsg, setNotificationMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modals state
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [selectedFileId, setSelectedFileId] = useState<number | null>(null);
  const [previewFile, setPreviewFile] = useState<{ id: number; name: string; mimeType?: string } | null>(null);
  const [folderAccessId, setFolderAccessId] = useState<number | null>(null);
  const [sharedInfo, setSharedInfo] = useState<any>(null);
  const [sharedError, setSharedError] = useState<string | null>(null);
  
  // Notifications dropdown
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Initialize and check current user
  useEffect(() => {
    checkAuth();
  }, []);

  useEffect(() => {
    if (!currentUser || !sharedToken) return;
    let active = true;
    setSharedInfo(null);
    setSharedError(null);
    api.shared.get(sharedToken).then(data => {
      if (active) setSharedInfo(data);
    }).catch((err: any) => {
      if (active) setSharedError(err.message || 'No se pudo abrir el documento compartido.');
    });
    return () => { active = false; };
  }, [currentUser?.id, sharedToken]);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setNotificationMsg({ type, text });
    setTimeout(() => setNotificationMsg(null), 4000);
  };

  const checkAuth = async () => {
    try {
      const data = await api.auth.me();
      setCurrentUser(data.user);
      loadFolder(null);
      loadNotifications();
      loadTagCatalog();
    } catch {
      setCurrentUser(null);
      setShowLoginModal(true);
    }
  };

  const loadNotifications = async () => {
    try {
      const data = await api.notifications.list();
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch {}
  };

  useEffect(() => {
    if (!currentUser) return;
    const timer = window.setInterval(loadNotifications, 30000);
    return () => window.clearInterval(timer);
  }, [currentUser?.id]);

  const loadTagCatalog = async () => {
    try {
      const data = await api.tags.list();
      setTagCatalog(data.tags || []);
    } catch (err: any) {
      showToast(err.message || 'No se pudieron cargar las etiquetas.', 'error');
    }
  };

  const loadFolder = async (folderId: number | null) => {
    setIsLoading(true);
    try {
      setCurrentFolderId(folderId);
      if (folderId) {
        const folderData = await api.folders.get(folderId);
        setCurrentFolder(folderData.folder);
        setBreadcrumbs(folderData.breadcrumbs);
      } else {
        setCurrentFolder(null);
        setBreadcrumbs([]);
      }

      const foldersData = await api.folders.list(folderId);
      setFolders(foldersData.folders || []);

      const filesData = await api.files.list(folderId);
      setFiles(filesData.files || []);
    } catch (err: any) {
      showToast(err.message || 'Error al cargar la carpeta', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim() && !searchTag) {
      loadFolder(currentFolderId);
      return;
    }

    setIsLoading(true);
    try {
      const data = await api.search({ q: searchQuery.trim() || undefined, tag: searchTag || undefined });
      setFiles(data.results || []);
      setFolders([]);
      showToast(`Se encontraron ${data.total} resultados en ${data.durationMs}ms`);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickLogin = async (username: string) => {
    try {
      const data = await api.auth.login(username, 'Password123!');
      setToken(data.token);
      setCurrentUser(data.user);
      setShowLoginModal(false);
      showToast(`¡Bienvenido/a, ${data.user.fullName}!`);
      loadFolder(null);
      loadNotifications();
      loadTagCatalog();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleLogout = async () => {
    try {
      await api.auth.logout();
    } catch {}
    removeToken();
    setCurrentUser(null);
    setShowLoginModal(true);
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: '#f8fafc' }}>
      {/* Toast Notification Alert */}
      {notificationMsg && (
        <div style={{
          position: 'fixed',
          top: '20px',
          right: '20px',
          zIndex: 9999,
          backgroundColor: notificationMsg.type === 'success' ? '#065f46' : '#991b1b',
          color: '#ffffff',
          padding: '12px 20px',
          borderRadius: '8px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          fontWeight: 500,
          animation: 'fadeIn 0.2s ease-out'
        }}>
          {notificationMsg.type === 'success' ? <CheckCircle size={20} /> : <AlertCircle size={20} />}
          <span>{notificationMsg.text}</span>
        </div>
      )}

      {/* Main Navbar */}
      <header style={{
        backgroundColor: '#ffffff',
        borderBottom: '1px solid #e2e8f0',
        padding: '0 24px',
        height: '64px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        position: 'sticky',
        top: 0,
        zIndex: 100
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            cursor: 'pointer'
          }} onClick={() => { setCurrentView('explorer'); loadFolder(null); }}>
            <div style={{
              backgroundColor: '#2563eb',
              color: '#ffffff',
              padding: '8px',
              borderRadius: '8px',
              display: 'flex'
            }}>
              <FileText size={22} />
            </div>
            <div>
              <h1 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#0f172a', lineHeight: 1.2 }}>
                Gestión Documental
              </h1>
              <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                Control de Versiones Empresarial
              </span>
            </div>
          </div>

          {/* Navigation Links */}
          <nav style={{ display: 'flex', gap: '8px', marginLeft: '32px' }}>
            <button
              onClick={() => setCurrentView('explorer')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: currentView === 'explorer' ? '#eff6ff' : 'transparent',
                color: currentView === 'explorer' ? '#2563eb' : '#475569',
                fontWeight: currentView === 'explorer' ? 600 : 500,
                cursor: 'pointer'
              }}
            >
              <FolderIcon size={18} />
              <span>Mis Documentos</span>
            </button>

            {currentUser && ['admin', 'editor'].includes(currentUser.role) && (
              <button
                onClick={() => setCurrentView('trash')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: currentView === 'trash' ? '#eff6ff' : 'transparent',
                  color: currentView === 'trash' ? '#2563eb' : '#475569',
                  fontWeight: currentView === 'trash' ? 600 : 500,
                  cursor: 'pointer'
                }}
              >
                <Trash2 size={18} />
                <span>Papelera</span>
              </button>
            )}

            {currentUser && currentUser.role === 'admin' && (
              <button
                onClick={() => setCurrentView('admin')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: currentView === 'admin' ? '#eff6ff' : 'transparent',
                  color: currentView === 'admin' ? '#2563eb' : '#475569',
                  fontWeight: currentView === 'admin' ? 600 : 500,
                  cursor: 'pointer'
                }}
              >
                <Shield size={18} />
                <span>Administración</span>
              </button>
            )}
          </nav>
        </div>

        {/* User and Notification Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          {currentUser ? (
            <>
              {/* Notifications */}
              <div style={{ position: 'relative' }}>
                <button
                  onClick={() => setShowNotifications(!showNotifications)}
                  aria-label="Ver notificaciones"
                  style={{
                    position: 'relative',
                    background: 'none',
                    border: 'none',
                    padding: '8px',
                    borderRadius: '6px',
                    color: '#64748b',
                    cursor: 'pointer'
                  }}
                >
                  <Bell size={20} />
                  {unreadCount > 0 && (
                    <span style={{
                      position: 'absolute',
                      top: '4px',
                      right: '4px',
                      backgroundColor: '#ef4444',
                      color: '#ffffff',
                      borderRadius: '10px',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      padding: '1px 5px',
                      minWidth: '16px'
                    }}>
                      {unreadCount}
                    </span>
                  )}
                </button>

                {showNotifications && (
                  <div style={{
                    position: 'absolute',
                    right: 0,
                    top: '44px',
                    width: '320px',
                    backgroundColor: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    boxShadow: '0 10px 25px rgba(0,0,0,0.1)',
                    zIndex: 200,
                    padding: '12px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <h4 style={{ fontSize: '0.875rem', fontWeight: 600 }}>Notificaciones</h4>
                      {unreadCount > 0 && (
                        <button
                          onClick={async () => {
                            await api.notifications.markAllAsRead();
                            loadNotifications();
                          }}
                          style={{ fontSize: '0.75rem', color: '#2563eb', border: 'none', background: 'none', cursor: 'pointer' }}
                        >
                          Marcar leídas
                        </button>
                      )}
                    </div>
                    <div style={{ maxHeight: '280px', overflowY: 'auto' }}>
                      {notifications.length === 0 ? (
                        <p style={{ fontSize: '0.8rem', color: '#94a3b8', textAlign: 'center', padding: '16px 0' }}>
                          No hay notificaciones
                        </p>
                      ) : (
                        notifications.map(n => (
                          <div key={n.id} style={{
                            padding: '8px',
                            borderBottom: '1px solid #f1f5f9',
                            backgroundColor: n.is_read ? 'transparent' : '#f0fdf4'
                          }}>
                            <p style={{ fontSize: '0.8rem', fontWeight: 600, color: '#1e293b' }}>{n.title}</p>
                            <p style={{ fontSize: '0.75rem', color: '#64748b' }}>{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Profile card */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '6px 12px',
                backgroundColor: '#f1f5f9',
                borderRadius: '8px'
              }}>
                <div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#1e293b' }}>
                    {currentUser.fullName}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: '#64748b', textTransform: 'capitalize' }}>
                    Rol: {currentUser.role}
                  </div>
                </div>
                <button
                  onClick={handleLogout}
                  style={{
                    backgroundColor: 'transparent',
                    border: '1px solid #cbd5e1',
                    borderRadius: '4px',
                    padding: '4px 8px',
                    fontSize: '0.75rem',
                    color: '#64748b',
                    cursor: 'pointer'
                  }}
                >
                  Salir
                </button>
              </div>
            </>
          ) : (
            <button
              onClick={() => setShowLoginModal(true)}
              style={{
                backgroundColor: '#2563eb',
                color: '#ffffff',
                border: 'none',
                padding: '8px 16px',
                borderRadius: '6px',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Iniciar sesión
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main style={{ flex: 1, padding: '24px', maxWidth: '1400px', margin: '0 auto', width: '100%' }}>
        {sharedToken ? (
          <SharedFilePage token={sharedToken} info={sharedInfo} error={sharedError} />
        ) : (
          <>
        {currentView === 'explorer' && (
          <div>
            {/* Top Toolbar: Search + Actions */}
            <div style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '16px',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '20px'
            }}>
              {/* Search Bar (RF-09, RF-19) */}
              <form onSubmit={handleSearch} style={{ display: 'flex', gap: '8px', flex: '1', maxWidth: '700px' }}>
                <div style={{ position: 'relative', width: '100%' }}>
                  <Search size={18} style={{ position: 'absolute', left: '12px', top: '10px', color: '#94a3b8' }} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar por nombre, autor, etiqueta o contenido..."
                    aria-label="Buscar archivos"
                    style={{
                      width: '100%',
                      padding: '8px 12px 8px 38px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      fontSize: '0.875rem'
                    }}
                  />
                </div>
                <select
                  aria-label="Filtrar por etiqueta"
                  value={searchTag}
                  onChange={e => setSearchTag(e.target.value)}
                  style={{ minWidth: '145px', borderRadius: '6px', border: '1px solid #cbd5e1', padding: '7px', color: '#334155' }}
                >
                  <option value="">Todas las etiquetas</option>
                  {tagCatalog.map(tag => <option key={tag.id} value={tag.name}>{tag.name}</option>)}
                </select>
                <button
                  type="submit"
                  style={{
                    backgroundColor: '#f1f5f9',
                    border: '1px solid #cbd5e1',
                    borderRadius: '6px',
                    padding: '8px 16px',
                    fontSize: '0.875rem',
                    fontWeight: 500,
                    cursor: 'pointer'
                  }}
                >
                  Buscar
                </button>
              </form>

              {/* Action Buttons */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {currentUser && ['admin', 'editor'].includes(currentUser.role) && (
                  <>
                    <button
                      onClick={() => setShowNewFolderModal(true)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        backgroundColor: '#ffffff',
                        border: '1px solid #cbd5e1',
                        borderRadius: '6px',
                        padding: '8px 14px',
                        fontSize: '0.875rem',
                        fontWeight: 600,
                        color: '#334155',
                        cursor: 'pointer'
                      }}
                    >
                      <Plus size={16} />
                      <span>Nueva carpeta</span>
                    </button>

                    <button
                      onClick={() => setShowUploadModal(true)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        backgroundColor: '#2563eb',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '8px 16px',
                        fontSize: '0.875rem',
                        fontWeight: 600,
                        color: '#ffffff',
                        cursor: 'pointer',
                        boxShadow: '0 2px 4px rgba(37,99,235,0.2)'
                      }}
                    >
                      <Upload size={16} />
                      <span>Subir archivo</span>
                    </button>
                  </>
                )}

                {/* Grid / List switch */}
                <div style={{ display: 'flex', border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden' }}>
                  <button
                    onClick={() => setViewMode('grid')}
                    aria-label="Vista de cuadrícula"
                    style={{
                      padding: '7px 10px',
                      border: 'none',
                      backgroundColor: viewMode === 'grid' ? '#e2e8f0' : '#ffffff',
                      cursor: 'pointer',
                      display: 'flex'
                    }}
                  >
                    <Grid size={16} />
                  </button>
                  <button
                    onClick={() => setViewMode('list')}
                    aria-label="Vista de lista"
                    style={{
                      padding: '7px 10px',
                      border: 'none',
                      backgroundColor: viewMode === 'list' ? '#e2e8f0' : '#ffffff',
                      cursor: 'pointer',
                      display: 'flex'
                    }}
                  >
                    <List size={16} />
                  </button>
                </div>
              </div>
            </div>

            {/* Breadcrumb Navigation (RF-04, Sec 6.3) */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 16px',
              backgroundColor: '#ffffff',
              borderRadius: '8px',
              border: '1px solid #e2e8f0',
              marginBottom: '20px',
              fontSize: '0.875rem'
            }}>
              <span
                onClick={() => loadFolder(null)}
                style={{ cursor: 'pointer', color: currentFolderId === null ? '#0f172a' : '#2563eb', fontWeight: 600 }}
              >
                Inicio
              </span>
              {breadcrumbs.map((crumb) => (
                <React.Fragment key={crumb.id}>
                  <span style={{ color: '#94a3b8' }}>/</span>
                  <span
                    onClick={() => loadFolder(crumb.id)}
                    style={{
                      cursor: 'pointer',
                      color: crumb.id === currentFolderId ? '#0f172a' : '#2563eb',
                      fontWeight: crumb.id === currentFolderId ? 600 : 400
                    }}
                  >
                    {crumb.name}
                  </span>
                </React.Fragment>
              ))}
            </div>

            {/* Loading Indicator */}
            {isLoading && (
              <div style={{ textAlign: 'center', padding: '40px 0' }}>
                <RefreshCw size={28} className="animate-spin" style={{ color: '#2563eb', margin: '0 auto' }} />
                <p style={{ marginTop: '10px', fontSize: '0.875rem', color: '#64748b' }}>Cargando documentos...</p>
              </div>
            )}

            {/* Folders & Files Container */}
            {!isLoading && (
              <div>
                {/* Folders Section */}
                {folders.length > 0 && (
                  <div style={{ marginBottom: '24px' }}>
                    <h2 style={{ fontSize: '0.9rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', marginBottom: '12px' }}>
                      Carpetas ({folders.length})
                    </h2>
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                      gap: '12px'
                    }}>
                      {folders.map(f => (
                        <div
                          key={f.id}
                          onClick={() => loadFolder(f.id)}
                          style={{
                            padding: '14px',
                            backgroundColor: '#ffffff',
                            borderRadius: '8px',
                            border: '1px solid #e2e8f0',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px',
                            cursor: 'pointer',
                            transition: 'border-color 0.2s, box-shadow 0.2s'
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.borderColor = '#93c5fd';
                            e.currentTarget.style.boxShadow = '0 2px 6px rgba(0,0,0,0.05)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.borderColor = '#e2e8f0';
                            e.currentTarget.style.boxShadow = 'none';
                          }}
                        >
                          <FolderIcon size={24} style={{ color: '#3b82f6', flexShrink: 0 }} />
                          <div style={{ overflow: 'hidden' }}>
                            <div style={{ fontSize: '0.875rem', fontWeight: 600, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {f.name}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                              {f.files_count ?? 0} archivos
                            </div>
                          </div>
                          {f.can_manage && (
                            <button
                              onClick={event => {
                                event.stopPropagation();
                                setFolderAccessId(f.id);
                              }}
                              aria-label={`Administrar acceso a ${f.name}`}
                              title="Administrar quién puede acceder"
                              style={{ marginLeft: 'auto', border: '1px solid #cbd5e1', borderRadius: '6px', background: '#fff', padding: '6px', color: '#475569', cursor: 'pointer', flexShrink: 0 }}
                            >
                              <Shield size={15} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Files Section */}
                <div>
                  <h2 style={{ fontSize: '0.9rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', marginBottom: '12px' }}>
                    Archivos ({files.length})
                  </h2>

                  {files.length === 0 ? (
                    <div style={{
                      textAlign: 'center',
                      padding: '60px 20px',
                      backgroundColor: '#ffffff',
                      borderRadius: '8px',
                      border: '1px dashed #cbd5e1'
                    }}>
                      <FileText size={40} style={{ color: '#cbd5e1', margin: '0 auto 12px' }} />
                      <h3 style={{ fontSize: '1rem', fontWeight: 600, color: '#475569' }}>No hay archivos en esta carpeta</h3>
                      <p style={{ fontSize: '0.85rem', color: '#94a3b8', marginTop: '4px' }}>
                        Arrastra y suelta archivos aquí o utiliza el botón "Subir archivo".
                      </p>
                    </div>
                  ) : viewMode === 'grid' ? (
                    /* Grid View */
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                      gap: '16px'
                    }}>
                      {files.map(file => (
                        <div
                          key={file.id}
                          style={{
                            backgroundColor: '#ffffff',
                            borderRadius: '10px',
                            border: '1px solid #e2e8f0',
                            padding: '16px',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            position: 'relative'
                          }}
                        >
                          {/* File Card Header */}
                          <div>
                            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div style={{
                                  padding: '8px',
                                  borderRadius: '6px',
                                  backgroundColor: file.is_locked ? '#fef3c7' : '#eff6ff',
                                  color: file.is_locked ? '#d97706' : '#2563eb'
                                }}>
                                  <FileText size={20} />
                                </div>
                                <div>
                                  <h3
                                    onClick={() => setSelectedFileId(file.id)}
                                    style={{
                                      fontSize: '0.9rem',
                                      fontWeight: 600,
                                      color: '#0f172a',
                                      cursor: 'pointer',
                                      wordBreak: 'break-word'
                                    }}
                                  >
                                    {file.name}
                                  </h3>
                                  <span style={{
                                    display: 'inline-block',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    padding: '1px 6px',
                                    borderRadius: '4px',
                                    backgroundColor: '#e2e8f0',
                                    color: '#475569',
                                    marginTop: '2px'
                                  }}>
                                    v{file.version_number}
                                  </span>
                                </div>
                              </div>

                              {/* Lock status icon */}
                              {file.is_locked === 1 && (
                                <div title={`En edición por ${file.locked_by_name}`} style={{ color: '#d97706' }}>
                                  <Lock size={16} />
                                </div>
                              )}
                            </div>

                            {/* Tags */}
                            {file.tags && file.tags.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', margin: '8px 0' }}>
                                {file.tags.map(t => (
                                  <span key={t.id} style={{
                                    fontSize: '0.65rem',
                                    padding: '1px 6px',
                                    borderRadius: '10px',
                                    backgroundColor: t.color || '#3b82f6',
                                    color: '#ffffff',
                                    fontWeight: 600
                                  }}>
                                    {t.name}
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Meta info */}
                            <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '6px' }}>
                              <div>Tamaño: {(file.size_bytes / 1024).toFixed(1)} KB</div>
                              <div>Por: {file.author_name || 'Desconocido'}</div>
                              {file.comment && (
                                <div style={{
                                  marginTop: '6px',
                                  padding: '4px 8px',
                                  backgroundColor: '#f8fafc',
                                  borderRadius: '4px',
                                  fontSize: '0.7rem',
                                  fontStyle: 'italic',
                                  color: '#475569'
                                }}>
                                  "{file.comment}"
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Card Actions */}
                          <div style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginTop: '16px',
                            paddingTop: '12px',
                            borderTop: '1px solid #f1f5f9'
                          }}>
                            <button
                              onClick={() => setSelectedFileId(file.id)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                color: '#2563eb',
                                background: 'none',
                                border: 'none',
                                cursor: 'pointer'
                              }}
                            >
                              <History size={14} />
                              <span>Historial</span>
                            </button>

                            <div style={{ display: 'flex', gap: '6px' }}>
                              <button
                                onClick={() => setPreviewFile({ id: file.id, name: file.name, mimeType: file.mime_type })}
                                title="Vista previa"
                                aria-label="Vista previa del archivo"
                                style={{
                                  padding: '6px',
                                  borderRadius: '4px',
                                  border: '1px solid #e2e8f0',
                                  backgroundColor: '#ffffff',
                                  cursor: 'pointer',
                                  color: '#475569'
                                }}
                              >
                                <Eye size={14} />
                              </button>

                              <button
                                onClick={() => api.files.downloadCurrent(file.id, file.name).catch(err => showToast(err.message, 'error'))}
                                title="Descargar"
                                aria-label="Descargar archivo"
                                style={{
                                  padding: '6px',
                                  borderRadius: '4px',
                                  border: '1px solid #e2e8f0',
                                  backgroundColor: '#ffffff',
                                  color: '#475569',
                                  display: 'flex',
                                  cursor: 'pointer'
                                }}
                              >
                                <Download size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    /* List View */
                    <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
                        <thead style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                          <tr>
                            <th style={{ padding: '12px 16px', fontWeight: 600, color: '#475569' }}>Nombre</th>
                            <th style={{ padding: '12px 16px', fontWeight: 600, color: '#475569' }}>Versión</th>
                            <th style={{ padding: '12px 16px', fontWeight: 600, color: '#475569' }}>Estado</th>
                            <th style={{ padding: '12px 16px', fontWeight: 600, color: '#475569' }}>Tamaño</th>
                            <th style={{ padding: '12px 16px', fontWeight: 600, color: '#475569' }}>Autor</th>
                            <th style={{ padding: '12px 16px', fontWeight: 600, color: '#475569', textAlign: 'right' }}>Acciones</th>
                          </tr>
                        </thead>
                        <tbody>
                          {files.map(file => (
                            <tr key={file.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '12px 16px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <FileText size={18} style={{ color: '#2563eb' }} />
                                  <span
                                    onClick={() => setSelectedFileId(file.id)}
                                    style={{ fontWeight: 500, color: '#0f172a', cursor: 'pointer' }}
                                  >
                                    {file.name}
                                  </span>
                                </div>
                              </td>
                              <td style={{ padding: '12px 16px' }}>
                                <span style={{ padding: '2px 6px', backgroundColor: '#e2e8f0', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 600 }}>
                                  v{file.version_number}
                                </span>
                              </td>
                              <td style={{ padding: '12px 16px' }}>
                                {file.is_locked ? (
                                  <span style={{ color: '#d97706', fontSize: '0.75rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <Lock size={12} /> Bloqueado
                                  </span>
                                ) : (
                                  <span style={{ color: '#059669', fontSize: '0.75rem', fontWeight: 600 }}>
                                    Disponible
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: '12px 16px', color: '#64748b' }}>
                                {(file.size_bytes / 1024).toFixed(1)} KB
                              </td>
                              <td style={{ padding: '12px 16px', color: '#64748b' }}>
                                {file.author_name}
                              </td>
                              <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                                <button
                                  onClick={() => setSelectedFileId(file.id)}
                                  style={{ background: 'none', border: 'none', color: '#2563eb', fontWeight: 600, cursor: 'pointer', marginRight: '8px' }}
                                >
                                  Detalles
                                </button>
                                <button
                                  onClick={() => api.files.downloadCurrent(file.id, file.name).catch(err => showToast(err.message, 'error'))}
                                  style={{ color: '#64748b', textDecoration: 'none', background: 'none', border: 'none', cursor: 'pointer' }}
                                >
                                  Descargar
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Trash View (RF-10) */}
        {currentView === 'trash' && (
          <TrashView onRestored={() => showToast('Elemento restaurado con éxito.')} showToast={showToast} />
        )}

        {/* Admin View (RF-02, RF-11, RF-12, RF-21) */}
        {currentView === 'admin' && currentUser?.role === 'admin' && (
          <AdminView tab={adminTab} setTab={setAdminTab} showToast={showToast} />
        )}
          </>
        )}
      </main>

      {/* Login Modal */}
      {showLoginModal && (
        <LoginModal
          onLoginSuccess={(user) => {
            setCurrentUser(user);
            setShowLoginModal(false);
            loadFolder(null);
            loadNotifications();
            loadTagCatalog();
          }}
          onQuickLogin={handleQuickLogin}
        />
      )}

      {/* Upload File Modal (Drag & drop + progress bar) */}
      {showUploadModal && (
        <UploadModal
          folderId={currentFolderId}
          onClose={() => setShowUploadModal(false)}
          onUploadSuccess={() => {
            setShowUploadModal(false);
            showToast('Archivo subido con éxito.');
            loadFolder(currentFolderId);
          }}
        />
      )}

      {/* New Folder Modal */}
      {showNewFolderModal && (
        <NewFolderModal
          parentId={currentFolderId}
          onClose={() => setShowNewFolderModal(false)}
          onCreateSuccess={() => {
            setShowNewFolderModal(false);
            showToast('Carpeta creada con éxito.');
            loadFolder(currentFolderId);
          }}
        />
      )}

      {/* File Details / Version Timeline Modal */}
      {selectedFileId !== null && (
        <FileDetailModal
          fileId={selectedFileId}
          currentUser={currentUser}
          onClose={() => {
            setSelectedFileId(null);
            loadFolder(currentFolderId);
            loadTagCatalog();
          }}
          showToast={showToast}
        />
      )}

      {folderAccessId !== null && (
        <FolderAccessModal
          folderId={folderAccessId}
          onClose={() => setFolderAccessId(null)}
          showToast={showToast}
        />
      )}

      {/* Document Preview Modal (RF-18) */}
      {previewFile && (
        <PreviewModal
          file={previewFile}
          onClose={() => setPreviewFile(null)}
        />
      )}
    </div>
  );
}

// -------------------------------------------------------------
// SUB-COMPONENTS
// -------------------------------------------------------------

function SharedFilePage({ token, info, error }: { token: string; info: any; error: string | null }) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isOpening, setIsOpening] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  useEffect(() => {
    if (!info || (info.mimeType !== 'application/pdf' && !info.mimeType?.startsWith('image/'))) return;
    let active = true;
    setIsOpening(true);
    api.shared.previewUrl(token).then(url => {
      if (active) setPreviewUrl(url);
      else URL.revokeObjectURL(url);
    }).catch((err: any) => {
      if (active) setActionError(err.message || 'No se pudo abrir la vista previa.');
    }).finally(() => {
      if (active) setIsOpening(false);
    });
    return () => { active = false; };
  }, [token, info?.versionId, info?.mimeType]);

  const openFile = async () => {
    setIsOpening(true);
    setActionError(null);
    try {
      const url = await api.shared.previewUrl(token);
      setPreviewUrl(url);
    } catch (err: any) {
      setActionError(err.message || 'No se pudo abrir el documento.');
    } finally {
      setIsOpening(false);
    }
  };

  const downloadFile = async () => {
    setActionError(null);
    try {
      await api.shared.download(token, info.fileName);
    } catch (err: any) {
      setActionError(err.message || 'No se pudo descargar el documento.');
    }
  };

  return (
    <section style={{ maxWidth: '900px', margin: '32px auto', background: '#fff', borderRadius: '12px', padding: '28px', boxShadow: '0 4px 16px rgba(15,23,42,0.08)' }}>
      <a href="/" style={{ color: '#2563eb', fontSize: '0.9rem', textDecoration: 'none' }}>← Volver a mis documentos</a>
      <h2 style={{ margin: '18px 0 6px', color: '#0f172a' }}>Documento compartido</h2>
      {error ? (
        <p role="alert" style={{ color: '#b91c1c' }}>{error}</p>
      ) : !info ? (
        <p role="status" style={{ color: '#64748b' }}>Comprobando el acceso al documento...</p>
      ) : (
        <>
          <p style={{ color: '#334155', marginBottom: '4px' }}>{info.fileName}</p>
          <p style={{ color: '#64748b', fontSize: '0.875rem', marginTop: 0 }}>
            Versión {info.versionNumber} · Enlace válido hasta {new Date(info.expiresAt).toLocaleString()}
          </p>
          {actionError && <p role="alert" style={{ color: '#b91c1c' }}>{actionError}</p>}
          <div style={{ display: 'flex', gap: '10px', margin: '20px 0' }}>
            <button type="button" onClick={openFile} disabled={isOpening} style={{ padding: '10px 16px', background: '#2563eb', color: '#fff', border: 0, borderRadius: '6px', cursor: 'pointer' }}>
              {isOpening ? 'Abriendo...' : previewUrl ? 'Volver a abrir' : 'Abrir documento'}
            </button>
            <button type="button" onClick={downloadFile} style={{ padding: '10px 16px', background: '#f1f5f9', color: '#0f172a', border: 0, borderRadius: '6px', cursor: 'pointer' }}>
              Descargar
            </button>
          </div>
          {previewUrl && (
            <iframe
              title={`Vista de ${info.fileName}`}
              src={previewUrl}
              style={{ width: '100%', height: '65vh', border: '1px solid #e2e8f0', borderRadius: '8px' }}
            />
          )}
        </>
      )}
    </section>
  );
}

function LoginModal({ onLoginSuccess, onQuickLogin }: { onLoginSuccess: (u: User) => void; onQuickLogin: (u: string) => void }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('Password123!');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const data = await api.auth.login(username, password);
      setToken(data.token);
      onLoginSuccess(data.user);
    } catch (err: any) {
      setError(err.message || 'Error de autenticación');
    }
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px'
    }}>
      <div style={{ backgroundColor: '#ffffff', borderRadius: '12px', width: '100%', maxWidth: '440px', padding: '28px' }}>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#0f172a', textAlign: 'center', marginBottom: '8px' }}>
          Gestión Documental
        </h2>
        <p style={{ fontSize: '0.85rem', color: '#64748b', textAlign: 'center', marginBottom: '20px' }}>
          Plataforma web con control de versiones inmutable
        </p>

        {error && (
          <div style={{ padding: '8px 12px', backgroundColor: '#fee2e2', color: '#b91c1c', borderRadius: '6px', fontSize: '0.85rem', marginBottom: '14px' }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '12px' }}>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>Usuario</label>
            <input
              type="text"
              value={username}
              onChange={e => setUsername(e.target.value)}
              required
              style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
            />
          </div>

          <div style={{ marginBottom: '20px' }}>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>Contraseña</label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
            />
          </div>

          <button
            type="submit"
            style={{
              width: '100%', backgroundColor: '#2563eb', color: '#ffffff', border: 'none',
              padding: '10px', borderRadius: '6px', fontWeight: 600, cursor: 'pointer'
            }}
          >
            Ingresar al sistema
          </button>
        </form>

        <div style={{ marginTop: '24px', paddingTop: '16px', borderTop: '1px solid #e2e8f0' }}>
          <p style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', marginBottom: '8px', textAlign: 'center' }}>
            Acceso Rápido por Rol
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <button
              onClick={() => onQuickLogin('admin')}
              style={{ padding: '6px', fontSize: '0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', cursor: 'pointer' }}
            >
              👑 Administrador
            </button>
            <button
              onClick={() => onQuickLogin('editor')}
              style={{ padding: '6px', fontSize: '0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', cursor: 'pointer' }}
            >
              ✍️ Editor
            </button>
            <button
              onClick={() => onQuickLogin('revisor')}
              style={{ padding: '6px', fontSize: '0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', cursor: 'pointer' }}
            >
              🔍 Revisor
            </button>
            <button
              onClick={() => onQuickLogin('lector')}
              style={{ padding: '6px', fontSize: '0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', cursor: 'pointer' }}
            >
              📖 Lector
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function UploadModal({ folderId, onClose, onUploadSuccess }: { folderId: number | null; onClose: () => void; onUploadSuccess: () => void }) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [comment, setComment] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setSelectedFile(e.dataTransfer.files[0]);
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    setIsUploading(true);
    setProgress(0);
    setUploadError(null);

    const formData = new FormData();
    formData.append('file', selectedFile);
    formData.append('comment', comment.trim());
    if (folderId) formData.append('folder_id', String(folderId));

    try {
      await api.files.upload(formData, setProgress);
      onUploadSuccess();
    } catch (err: any) {
      setUploadError(err.message || 'No se pudo subir el documento. Revisa los datos e inténtalo otra vez.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="upload-dialog-title" style={{
      position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px'
    }}>
      <div style={{ backgroundColor: '#ffffff', borderRadius: '12px', width: '100%', maxWidth: '500px', padding: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h3 id="upload-dialog-title" style={{ fontSize: '1.1rem', fontWeight: 700 }}>Subir nuevo documento</h3>
          <button type="button" onClick={onClose} disabled={isUploading} aria-label="Cerrar ventana" style={{ border: 'none', background: 'none', cursor: 'pointer' }}><X size={20} /></button>
        </div>

        <form onSubmit={handleUpload}>
          {/* Drag & Drop Box */}
          <div
            onDragOver={e => e.preventDefault()}
            onDrop={handleDrop}
            role="button"
            tabIndex={0}
            aria-label="Seleccionar un documento o arrastrarlo aquí"
            aria-describedby="upload-file-help"
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                document.getElementById('fileInput')?.click();
              }
            }}
            style={{
              border: '2px dashed #93c5fd',
              borderRadius: '8px',
              padding: '30px 20px',
              textAlign: 'center',
              backgroundColor: '#f8fafc',
              cursor: 'pointer',
              marginBottom: '16px'
            }}
            onClick={() => document.getElementById('fileInput')?.click()}
          >
            <Upload size={32} style={{ color: '#2563eb', margin: '0 auto 8px' }} />
            <p style={{ fontSize: '0.875rem', fontWeight: 600, color: '#1e293b' }}>
              {selectedFile ? selectedFile.name : 'Arrastra y suelta tu archivo aquí'}
            </p>
            <p style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '4px' }}>
              {selectedFile ? `${(selectedFile.size / 1024).toFixed(1)} KB` : 'o haz clic para explorar en tu equipo'}
            </p>
            <p id="upload-file-help" style={{ fontSize: '0.75rem', color: '#475569', marginTop: '4px' }}>
              Puedes subir documentos de hasta 500 MB.
            </p>
            <input
              id="fileInput"
              type="file"
              aria-label="Elegir documento"
              disabled={isUploading}
              onChange={e => e.target.files && setSelectedFile(e.target.files[0])}
              style={{ position: 'absolute', width: '1px', height: '1px', padding: 0, margin: '-1px', overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap', border: 0 }}
            />
          </div>

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#334155', marginBottom: '4px' }}>
              Comentario obligatorio sobre el documento (RF-06) *
            </label>
            <input
              type="text"
              required
              aria-label="Comentario sobre los cambios"
              value={comment}
              onChange={e => setComment(e.target.value)}
              placeholder="Ej: Versión 1.0 lista para revisión interna"
              style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
            />
          </div>

          {/* Progress Bar */}
          {isUploading && (
            <div style={{ marginBottom: '16px' }}>
              <div
                role="progressbar"
                aria-label="Progreso de subida del documento"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                style={{ height: '8px', backgroundColor: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}
              >
                <div style={{ width: `${progress}%`, height: '100%', backgroundColor: '#2563eb', transition: 'width 0.3s' }} />
              </div>
              <p role="status" aria-live="polite" style={{ fontSize: '0.75rem', color: '#334155', marginTop: '4px', textAlign: 'right' }}>
                {progress < 100 ? `Enviando documento... ${progress}%` : 'Documento enviado. Guardando...'}
              </p>
            </div>
          )}
          {uploadError && <p role="alert" style={{ color: '#b91c1c', marginBottom: '14px' }}>{uploadError}</p>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={isUploading}
              style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', cursor: 'pointer' }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!selectedFile || isUploading}
              style={{
                padding: '8px 16px', borderRadius: '6px', border: 'none',
                backgroundColor: !selectedFile || isUploading ? '#94a3b8' : '#2563eb',
                color: '#ffffff', fontWeight: 600, cursor: 'pointer'
              }}
            >
              Subir archivo
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function NewFolderModal({ parentId, onClose, onCreateSuccess }: { parentId: number | null; onClose: () => void; onCreateSuccess: () => void }) {
  const [name, setName] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await api.folders.create(name.trim(), parentId);
      onCreateSuccess();
    } catch (err: any) {
      setErrorMessage(err.message || 'No se pudo crear la carpeta. Revisa el nombre e inténtalo otra vez.');
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="new-folder-title" style={{
      position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px'
    }}>
      <div style={{ backgroundColor: '#ffffff', borderRadius: '12px', width: '100%', maxWidth: '400px', padding: '24px' }}>
        <h3 id="new-folder-title" style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '16px' }}>Crear nueva carpeta</h3>
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '16px' }}>
            <label htmlFor="new-folder-name" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '4px' }}>Nombre de la carpeta</label>
            <input
              id="new-folder-name"
              type="text"
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Ej: Contabilidad 2026"
              style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
            />
          </div>
          {errorMessage && <p role="alert" style={{ color: '#b91c1c' }}>{errorMessage}</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button type="button" onClick={onClose} style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid #cbd5e1' }}>Cancelar</button>
            <button type="submit" style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', backgroundColor: '#2563eb', color: '#fff', fontWeight: 600 }}>Crear</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function FileDetailModal({ fileId, currentUser, onClose, showToast }: { fileId: number; currentUser: User | null; onClose: () => void; showToast: (msg: string, t?: any) => void }) {
  const [file, setFile] = useState<any>(null);
  const [versions, setVersions] = useState<any[]>([]);
  const [comments, setComments] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [reviewers, setReviewers] = useState<any[]>([]);
  const [tagCatalog, setTagCatalog] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'timeline' | 'diff' | 'comments' | 'review' | 'tags'>('timeline');
  
  // New version form
  const [showNewVersionBox, setShowNewVersionBox] = useState(false);
  const [newVersionFile, setNewVersionFile] = useState<File | null>(null);
  const [newVersionComment, setNewVersionComment] = useState('');
  const [isUploadingVersion, setIsUploadingVersion] = useState(false);
  const [versionUploadProgress, setVersionUploadProgress] = useState(0);
  const [versionUploadError, setVersionUploadError] = useState<string | null>(null);
  
  // Diff selection
  const [diffVA, setDiffVA] = useState<number>(1);
  const [diffVB, setDiffVB] = useState<number>(1);
  const [diffResult, setDiffResult] = useState<any>(null);

  // New comment
  const [commentText, setCommentText] = useState('');
  const [commentVersionId, setCommentVersionId] = useState('');
  const [reviewerId, setReviewerId] = useState('');
  const [reviewRequestNotes, setReviewRequestNotes] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<number, string>>({});
  const [selectedTagId, setSelectedTagId] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#3b82f6');
  const [editingTagId, setEditingTagId] = useState<number | null>(null);
  const [editingTagName, setEditingTagName] = useState('');
  const [editingTagColor, setEditingTagColor] = useState('#3b82f6');
  const [mentionDirectory, setMentionDirectory] = useState<any[]>([]);

  // Share link token
  const [shareLink, setShareLink] = useState<string | null>(null);

  useEffect(() => {
    loadData();
  }, [fileId]);

  const loadData = async () => {
    try {
      const [fileData, verData, commData, reviewData, reviewerData, tagData, directoryData] = await Promise.all([
        api.files.get(fileId),
        api.files.getVersions(fileId),
        api.files.getComments(fileId),
        api.files.getReviews(fileId),
        api.users.reviewers(),
        api.tags.list(),
        api.users.directory()
      ]);
      setFile(fileData.file);
      setVersions(verData.versions || []);
      if (verData.versions.length >= 2) {
        setDiffVA(verData.versions[1].version_number);
        setDiffVB(verData.versions[0].version_number);
      }
      setComments(commData.comments || []);
      setReviews(reviewData.reviews || []);
      setReviewers(reviewerData.reviewers || []);
      setTagCatalog(tagData.tags || []);
      setMentionDirectory(directoryData.users || []);
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleToggleLock = async () => {
    try {
      if (file.is_locked) {
        const isAdmin = currentUser?.role === 'admin';
        await api.files.unlock(fileId, isAdmin);
        showToast('Bloqueo liberado con éxito.');
      } else {
        await api.files.lock(fileId);
        showToast('Archivo bloqueado para tu edición exclusiva.');
      }
      loadData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleUploadNewVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVersionFile || !newVersionComment.trim()) return;

    const formData = new FormData();
    formData.append('file', newVersionFile);
    formData.append('comment', newVersionComment.trim());

    setIsUploadingVersion(true);
    setVersionUploadProgress(0);
    setVersionUploadError(null);
    try {
      await api.files.uploadNewVersion(fileId, formData, setVersionUploadProgress);
      showToast('Nueva versión publicada con éxito.');
      setShowNewVersionBox(false);
      setNewVersionFile(null);
      setNewVersionComment('');
      loadData();
    } catch (err: any) {
      setVersionUploadError(err.message || 'No se pudo enviar el documento. Inténtalo nuevamente.');
    } finally {
      setIsUploadingVersion(false);
    }
  };

  const handleRestoreVersion = async (versionNum: number) => {
    const confirm = window.confirm(
      `¿Desea restaurar la versión ${versionNum}?\n\nEsta acción creará una nueva versión (${versions.length + 1}) con el contenido exacto de la versión ${versionNum}, conservando todo el historial anterior intacto.`
    );
    if (!confirm) return;

    try {
      await api.files.restoreVersion(fileId, versionNum);
      showToast(`Versión ${versionNum} restaurada con éxito como la nueva versión vigente.`);
      loadData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleRunDiff = async () => {
    try {
      const data = await api.files.diff(fileId, diffVA, diffVB);
      setDiffResult(data);
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    try {
      await api.files.addComment(fileId, commentText.trim(), commentVersionId ? Number(commentVersionId) : undefined);
      setCommentText('');
      setCommentVersionId('');
      loadData();
      showToast('Comentario publicado.');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleToggleFollow = async () => {
    try {
      if (file.is_following) await api.files.unfollow(fileId);
      else await api.files.follow(fileId);
      await loadData();
      showToast(file.is_following ? 'Dejaste de seguir este documento.' : 'Ahora recibirás avisos cuando cambie este documento.');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleRequestReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewerId) return;
    try {
      await api.files.requestReview(fileId, Number(reviewerId), reviewRequestNotes);
      setReviewRequestNotes('');
      await loadData();
      showToast('La solicitud se envió al revisor.');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleSubmitReview = async (reviewId: number, status: 'reviewed' | 'changes_requested') => {
    try {
      await api.files.submitReview(fileId, reviewId, status, reviewNotes[reviewId] || '');
      await loadData();
      showToast(status === 'reviewed' ? 'El documento quedó marcado como revisado.' : 'Se enviaron las observaciones.');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleAssignTag = async () => {
    if (!selectedTagId) return;
    try {
      await api.tags.assign(fileId, Number(selectedTagId));
      setSelectedTagId('');
      await loadData();
      showToast('Etiqueta agregada al documento.');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleRemoveTag = async (tagId: number) => {
    try {
      await api.tags.unassign(fileId, tagId);
      await loadData();
      showToast('Etiqueta quitada del documento.');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    try {
      const { tag } = await api.tags.create({ name: newTagName.trim(), color: newTagColor });
      setNewTagName('');
      setTagCatalog(current => [...current, tag]);
      setSelectedTagId(String(tag.id));
      showToast('Etiqueta creada. Puedes agregarla a este documento.');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleUpdateTag = async (tagId: number) => {
    try {
      await api.tags.update(tagId, { name: editingTagName.trim(), color: editingTagColor });
      setEditingTagId(null);
      await loadData();
      showToast('Etiqueta actualizada.');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteTag = async (tagId: number, name: string) => {
    if (!window.confirm(`¿Eliminar la etiqueta "${name}" de todo el catálogo y de los documentos asociados?`)) return;
    try {
      await api.tags.delete(tagId);
      await loadData();
      showToast('Etiqueta eliminada.');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleShare = async () => {
    try {
      const data = await api.files.createShareLink(fileId, 24);
      setShareLink(`${window.location.origin}${data.shareUrl}`);
      showToast('Enlace de consulta generado (válido por 24 horas).');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('¿Mover este archivo a la papelera? Podrá restaurarlo cuando lo necesite.')) return;
    try {
      await api.files.delete(fileId);
      showToast('Archivo movido a la papelera.');
      onClose();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  if (!file) return null;

  return (
    <div style={{
      position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px'
    }}>
      <div style={{
        backgroundColor: '#ffffff', borderRadius: '12px', width: '100%', maxWidth: '850px',
        maxHeight: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden'
      }}>
        {/* Modal Header */}
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: '#0f172a' }}>{file.name}</h2>
              <span style={{ fontSize: '0.75rem', fontWeight: 700, padding: '2px 8px', borderRadius: '4px', backgroundColor: '#2563eb', color: '#ffffff' }}>
                v{file.version_number} (Vigente)
              </span>
            </div>
            <p style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '4px' }}>
              Carpeta: {file.folder_name || 'Raíz (Inicio)'} • {(file.size_bytes / 1024).toFixed(1)} KB • Por {file.author_name}
            </p>
          </div>
          <button onClick={onClose} aria-label="Cerrar modal" style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#64748b' }}><X size={20} /></button>
        </div>

        {/* Lock Banner (RF-08) */}
        {file.is_locked ? (
          <div style={{ padding: '10px 24px', backgroundColor: '#fef3c7', borderBottom: '1px solid #fde68a', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', color: '#92400e' }}>
              <Lock size={16} />
              <span>Bloqueado para edición por <strong>{file.locked_by_name}</strong> desde {new Date(file.locked_at).toLocaleTimeString('es-ES')}.</span>
            </div>
            {currentUser && (currentUser.id === file.locked_by_id || currentUser.role === 'admin') && (
              <button
                onClick={handleToggleLock}
                style={{ padding: '4px 10px', fontSize: '0.75rem', borderRadius: '4px', border: '1px solid #b45309', backgroundColor: '#ffffff', color: '#b45309', fontWeight: 600, cursor: 'pointer' }}
              >
                Liberar bloqueo
              </button>
            )}
          </div>
        ) : (
          <div style={{ padding: '10px 24px', backgroundColor: '#f0fdf4', borderBottom: '1px solid #bbf7d0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.85rem', color: '#166534', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <CheckCircle size={16} /> Archivo disponible para consulta y edición.
            </span>
            {currentUser && ['admin', 'editor'].includes(currentUser.role) && (
              <button
                onClick={handleToggleLock}
                style={{ padding: '4px 10px', fontSize: '0.75rem', borderRadius: '4px', border: '1px solid #166534', backgroundColor: '#ffffff', color: '#166534', fontWeight: 600, cursor: 'pointer' }}
              >
                Bloquear para editar
              </button>
            )}
          </div>
        )}

        {/* Action Toolbar */}
        <div style={{ padding: '12px 24px', backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button
            onClick={handleToggleFollow}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', backgroundColor: file.is_following ? '#eff6ff' : '#fff', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
          >
            <Bell size={14} /> {file.is_following ? 'Dejar de seguir' : 'Avisarme de cambios'}
          </button>
          <button
            onClick={() => api.files.downloadCurrent(fileId, file.name).catch(err => showToast(err.message, 'error'))}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px',
              backgroundColor: '#2563eb', color: '#ffffff', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 600, border: 'none', cursor: 'pointer'
            }}
          >
            <Download size={14} /> Descargar vigente
          </button>

          {currentUser && ['admin', 'editor'].includes(currentUser.role) && (
            <button
              onClick={() => setShowNewVersionBox(!showNewVersionBox)}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px',
                backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer'
              }}
            >
              <Upload size={14} /> Subir nueva versión
            </button>
          )}

          <button
            onClick={handleShare}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px',
              backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer'
            }}
          >
            <Share2 size={14} /> Compartir enlace
          </button>

          {currentUser && ['admin', 'editor'].includes(currentUser.role) && (
            <button
              onClick={handleDelete}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px',
                backgroundColor: '#ffffff', border: '1px solid #fca5a5', borderRadius: '6px', fontSize: '0.8rem', color: '#dc2626', fontWeight: 600, cursor: 'pointer', marginLeft: 'auto'
              }}
            >
              <Trash2 size={14} /> Enviar a papelera
            </button>
          )}
        </div>

        {/* Share link box */}
        {shareLink && (
          <div style={{ padding: '10px 24px', backgroundColor: '#eff6ff', borderBottom: '1px solid #bfdbfe', fontSize: '0.8rem' }}>
            <strong>Enlace generado: </strong>
            <input
              type="text"
              readOnly
              value={shareLink}
              style={{ width: '320px', padding: '4px 8px', borderRadius: '4px', border: '1px solid #cbd5e1', marginLeft: '8px' }}
            />
          </div>
        )}

        {/* New Version Upload Box */}
        {showNewVersionBox && (
          <div style={{ padding: '16px 24px', backgroundColor: '#f1f5f9', borderBottom: '1px solid #cbd5e1' }}>
            <h4 style={{ fontSize: '0.875rem', fontWeight: 600, marginBottom: '8px' }}>Publicar Versión {versions.length + 1}</h4>
            <form onSubmit={handleUploadNewVersion} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <input
                type="file"
                required
                aria-label="Elegir archivo para la nueva versión"
                disabled={isUploadingVersion}
                onChange={e => e.target.files && setNewVersionFile(e.target.files[0])}
                style={{ fontSize: '0.8rem' }}
              />
              <input
                type="text"
                required
                aria-label="Comentario sobre los cambios de esta versión"
                disabled={isUploadingVersion}
                value={newVersionComment}
                onChange={e => setNewVersionComment(e.target.value)}
                placeholder="Comentario obligatorio sobre los cambios realizados *"
                style={{ padding: '6px 10px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
              />
              {isUploadingVersion && (
                <div>
                  <div
                    role="progressbar"
                    aria-label="Progreso de subida del documento"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={versionUploadProgress}
                    style={{ height: '8px', backgroundColor: '#e2e8f0', borderRadius: '4px', overflow: 'hidden' }}
                  >
                    <div style={{ width: `${versionUploadProgress}%`, height: '100%', backgroundColor: '#2563eb' }} />
                  </div>
                  <p role="status" aria-live="polite">
                    {versionUploadProgress < 100
                      ? `Enviando documento... ${versionUploadProgress}%`
                      : 'Documento enviado. Guardando...'}
                  </p>
                </div>
              )}
              {versionUploadError && <p role="alert" style={{ color: '#b91c1c' }}>{versionUploadError}</p>}
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="submit"
                  disabled={isUploadingVersion}
                  style={{ padding: '6px 14px', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
                >
                  {isUploadingVersion ? 'Enviando...' : 'Guardar y publicar versión'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewVersionBox(false)}
                  disabled={isUploadingVersion}
                  style={{ padding: '6px 12px', background: 'none', border: '1px solid #cbd5e1', borderRadius: '4px', fontSize: '0.8rem', cursor: 'pointer' }}
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Navigation Tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid #e2e8f0', padding: '0 24px', backgroundColor: '#ffffff' }}>
          <button
            onClick={() => setActiveTab('timeline')}
            style={{
              padding: '12px 16px', border: 'none', background: 'none', fontWeight: activeTab === 'timeline' ? 700 : 500,
              color: activeTab === 'timeline' ? '#2563eb' : '#64748b', borderBottom: activeTab === 'timeline' ? '2px solid #2563eb' : 'none', cursor: 'pointer'
            }}
          >
            Historial de Versiones ({versions.length})
          </button>
          <button
            onClick={() => { setActiveTab('diff'); handleRunDiff(); }}
            style={{
              padding: '12px 16px', border: 'none', background: 'none', fontWeight: activeTab === 'diff' ? 700 : 500,
              color: activeTab === 'diff' ? '#2563eb' : '#64748b', borderBottom: activeTab === 'diff' ? '2px solid #2563eb' : 'none', cursor: 'pointer'
            }}
          >
            Comparar versiones
          </button>
          <button
            onClick={() => setActiveTab('comments')}
            style={{
              padding: '12px 16px', border: 'none', background: 'none', fontWeight: activeTab === 'comments' ? 700 : 500,
              color: activeTab === 'comments' ? '#2563eb' : '#64748b', borderBottom: activeTab === 'comments' ? '2px solid #2563eb' : 'none', cursor: 'pointer'
            }}
          >
            Comentarios ({comments.length})
          </button>
          <button
            onClick={() => setActiveTab('review')}
            style={{
              padding: '12px 16px', border: 'none', background: 'none', fontWeight: activeTab === 'review' ? 700 : 500,
              color: activeTab === 'review' ? '#2563eb' : '#64748b', borderBottom: activeTab === 'review' ? '2px solid #2563eb' : 'none', cursor: 'pointer'
            }}
          >
            Revisión {file.review_status && file.review_status !== 'none' ? `(${file.review_status === 'pending' ? 'pendiente' : file.review_status === 'reviewed' ? 'revisada' : 'con observaciones'})` : ''}
          </button>
          <button
            onClick={() => setActiveTab('tags')}
            style={{
              padding: '12px 16px', border: 'none', background: 'none', fontWeight: activeTab === 'tags' ? 700 : 500,
              color: activeTab === 'tags' ? '#2563eb' : '#64748b', borderBottom: activeTab === 'tags' ? '2px solid #2563eb' : 'none', cursor: 'pointer'
            }}
          >
            Etiquetas ({file.tags?.length || 0})
          </button>
        </div>

        {/* Tab Content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>
          {activeTab === 'timeline' && (
            <div style={{ position: 'relative', paddingLeft: '24px' }}>
              {/* Vertical timeline line */}
              <div style={{ position: 'absolute', left: '7px', top: '8px', bottom: '8px', width: '2px', backgroundColor: '#e2e8f0' }} />

              {versions.map((ver, idx) => (
                <div key={ver.id} style={{ position: 'relative', marginBottom: '24px' }}>
                  {/* Timeline circle node */}
                  <div style={{
                    position: 'absolute', left: '-24px', top: '4px', width: '16px', height: '16px', borderRadius: '50%',
                    backgroundColor: ver.is_current ? '#2563eb' : '#94a3b8', border: '3px solid #ffffff', boxShadow: '0 0 0 2px #e2e8f0'
                  }} />

                  <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e2e8f0', padding: '14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: '#0f172a' }}>
                          Versión {ver.version_number}
                        </h4>
                        {ver.is_current === 1 && (
                          <span style={{ fontSize: '0.7rem', padding: '1px 6px', backgroundColor: '#dcfce7', color: '#15803d', borderRadius: '4px', fontWeight: 600 }}>
                            Vigente
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                        {new Date(ver.created_at).toLocaleString('es-ES')}
                      </div>
                    </div>

                    <p style={{ fontSize: '0.85rem', color: '#334155', marginBottom: '8px', fontStyle: 'italic' }}>
                      "{ver.comment}"
                    </p>

                    <div style={{ fontSize: '0.75rem', color: '#64748b', display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                      <span>Autor: <strong>{ver.author_name}</strong></span>
                      <span>Tamaño: {(ver.size_bytes / 1024).toFixed(1)} KB</span>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', marginTop: '12px', paddingTop: '8px', borderTop: '1px solid #f1f5f9' }}>
                      <button
                        onClick={() => api.files.downloadVersion(fileId, ver.version_number, file.name).catch(err => showToast(err.message, 'error'))}
                        style={{ fontSize: '0.75rem', color: '#2563eb', fontWeight: 600, textDecoration: 'none', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                      >
                        Descargar esta versión
                      </button>

                      {ver.is_current === 0 && currentUser && ['admin', 'editor'].includes(currentUser.role) && (
                        <button
                          onClick={() => handleRestoreVersion(ver.version_number)}
                          style={{
                            fontSize: '0.75rem', color: '#d97706', fontWeight: 600, background: 'none', border: 'none',
                            cursor: 'pointer', marginLeft: 'auto'
                          }}
                        >
                          Restaurar como nueva versión vigente
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'diff' && (
            <div>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '16px' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Comparar:</span>
                <select
                  value={diffVA}
                  onChange={e => setDiffVA(parseInt(e.target.value, 10))}
                  style={{ padding: '6px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                >
                  {versions.map(v => (
                    <option key={v.id} value={v.version_number}>Versión {v.version_number}</option>
                  ))}
                </select>
                <span style={{ fontSize: '0.85rem' }}>con</span>
                <select
                  value={diffVB}
                  onChange={e => setDiffVB(parseInt(e.target.value, 10))}
                  style={{ padding: '6px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                >
                  {versions.map(v => (
                    <option key={v.id} value={v.version_number}>Versión {v.version_number}</option>
                  ))}
                </select>
                <button
                  onClick={handleRunDiff}
                  style={{ padding: '6px 14px', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
                >
                  Comparar
                </button>
              </div>

              {diffResult && (
                <div>
                  <div style={{ backgroundColor: '#f8fafc', padding: '12px', borderRadius: '6px', border: '1px solid #e2e8f0', marginBottom: '16px', fontSize: '0.8rem' }}>
                    <strong>Metadatos:</strong>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '6px' }}>
                      <div>Versión {diffResult.metadataDiff.versionA.number}: {(diffResult.metadataDiff.versionA.sizeBytes / 1024).toFixed(1)} KB ({diffResult.metadataDiff.versionA.author})</div>
                      <div>Versión {diffResult.metadataDiff.versionB.number}: {(diffResult.metadataDiff.versionB.sizeBytes / 1024).toFixed(1)} KB ({diffResult.metadataDiff.versionB.author})</div>
                    </div>
                  </div>

                  {diffResult.isText && diffResult.contentDiff ? (
                    <div style={{ fontFamily: 'monospace', fontSize: '0.8rem', backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '12px', maxHeight: '350px', overflowY: 'auto' }}>
                      {diffResult.contentDiff.map((line: any, idx: number) => (
                        <div
                          key={idx}
                          style={{
                            padding: '2px 6px',
                            backgroundColor: line.type === 'added' ? '#dcfce7' : line.type === 'removed' ? '#fee2e2' : 'transparent',
                            color: line.type === 'added' ? '#166534' : line.type === 'removed' ? '#991b1b' : '#334155'
                          }}
                        >
                          {line.type === 'added' ? '+ ' : line.type === 'removed' ? '- ' : '  '}
                          {line.text}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
                      Para archivos binarios no textuales se comparan metadatos y sumas de verificación SHA-256 (RF-13).
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'comments' && (
            <div>
              <div style={{ maxHeight: '300px', overflowY: 'auto', marginBottom: '16px' }}>
                {comments.length === 0 ? (
                  <p style={{ fontSize: '0.85rem', color: '#94a3b8', textAlign: 'center', padding: '20px 0' }}>No hay comentarios en este archivo.</p>
                ) : (
                  comments.map(c => (
                    <div key={c.id} style={{ padding: '10px', backgroundColor: '#f8fafc', borderRadius: '6px', marginBottom: '8px', border: '1px solid #e2e8f0' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#64748b', marginBottom: '4px' }}>
                        <strong>{c.author_name}</strong>
                        <span>{new Date(c.created_at).toLocaleString('es-ES')}</span>
                      </div>
                      <p style={{ fontSize: '0.85rem', color: '#1e293b' }}>{c.text}</p>
                      <small style={{ color: '#64748b' }}>{c.version_number ? `Versión ${c.version_number}` : 'Comentario general del documento'}</small>
                    </div>
                  ))
                )}
              </div>

              {currentUser && (
                <form onSubmit={handleAddComment} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px' }}>
                  <input
                    type="text"
                    value={commentText}
                    onChange={e => setCommentText(e.target.value)}
                    list={`mention-directory-${fileId}`}
                    placeholder="Escribe un comentario (usa @usuario para mencionar)..."
                    style={{ flex: 1, padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                  />
                  <datalist id={`mention-directory-${fileId}`}>
                    {mentionDirectory.map(user => <option key={user.id} value={`@${user.username}`} />)}
                  </datalist>
                  <select
                    value={commentVersionId}
                    onChange={e => setCommentVersionId(e.target.value)}
                    aria-label="Vincular comentario a una versión"
                    style={{ gridColumn: '1 / -1', padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                  >
                    <option value="">Comentario general del documento</option>
                    {versions.map(version => <option key={version.id} value={version.id}>Vincular a la versión {version.version_number}</option>)}
                  </select>
                  <button
                    type="submit"
                    style={{ gridColumn: '1 / -1', justifySelf: 'end', padding: '8px 16px', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Enviar
                  </button>
                </form>
              )}
            </div>
          )}

          {activeTab === 'review' && (
            <div>
              <p style={{ color: '#475569', fontSize: '0.85rem', marginBottom: '16px' }}>
                La revisión es opcional: un documento pendiente o con observaciones sigue disponible para consulta y edición según tus permisos.
              </p>
              {currentUser && file.can_write && ['admin', 'editor'].includes(currentUser.role) && (
                <form onSubmit={handleRequestReview} style={{ display: 'grid', gap: '8px', padding: '14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', marginBottom: '18px' }}>
                  <strong style={{ fontSize: '0.9rem' }}>Solicitar una revisión</strong>
                  <select value={reviewerId} onChange={e => setReviewerId(e.target.value)} required style={{ padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px' }}>
                    <option value="">Selecciona un revisor</option>
                    {reviewers.map(reviewer => <option key={reviewer.id} value={reviewer.id}>{reviewer.full_name} (@{reviewer.username})</option>)}
                  </select>
                  <textarea value={reviewRequestNotes} onChange={e => setReviewRequestNotes(e.target.value)} placeholder="Instrucciones u observaciones para quien revisa (opcional)" rows={2} style={{ padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px', resize: 'vertical' }} />
                  <button type="submit" disabled={!reviewers.length} style={{ justifySelf: 'start', padding: '8px 12px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 600, cursor: reviewers.length ? 'pointer' : 'not-allowed' }}>
                    Enviar solicitud
                  </button>
                </form>
              )}
              {reviews.length === 0 ? (
                <p style={{ padding: '20px', textAlign: 'center', color: '#64748b' }}>Todavía no hay solicitudes de revisión para este documento.</p>
              ) : reviews.map(review => {
                const canDecide = review.status === 'pending' &&
                  (currentUser?.role === 'admin' || (currentUser?.role === 'reviewer' && Number(review.reviewer_id) === Number(currentUser.id)));
                return (
                  <div key={review.id} style={{ padding: '14px', marginBottom: '10px', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px' }}>
                      <strong>Versión {review.version_number} · Revisor: {review.reviewer_name}</strong>
                      <span style={{ color: review.status === 'pending' ? '#b45309' : '#166534', fontSize: '0.8rem', fontWeight: 600 }}>
                        {review.status === 'pending' ? 'Pendiente' : review.status === 'reviewed' ? 'Revisado' : 'Con observaciones'}
                      </span>
                    </div>
                    <p style={{ color: '#64748b', fontSize: '0.8rem', margin: '6px 0' }}>
                      Solicitó {review.requester_name} · {new Date(review.requested_at).toLocaleString('es-ES')}
                    </p>
                    {review.observations && <p style={{ fontSize: '0.85rem', whiteSpace: 'pre-wrap' }}>{review.observations}</p>}
                    {canDecide && (
                      <div style={{ display: 'grid', gap: '8px', marginTop: '10px' }}>
                        <textarea value={reviewNotes[review.id] || ''} onChange={e => setReviewNotes(current => ({ ...current, [review.id]: e.target.value }))} placeholder="Observaciones para quien solicitó la revisión" rows={2} style={{ padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                          <button onClick={() => handleSubmitReview(review.id, 'reviewed')} style={{ padding: '7px 10px', background: '#15803d', color: '#fff', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>Marcar como revisado</button>
                          <button onClick={() => handleSubmitReview(review.id, 'changes_requested')} style={{ padding: '7px 10px', background: '#b45309', color: '#fff', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>Enviar observaciones</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {activeTab === 'tags' && (
            <div>
              <h3 style={{ margin: '0 0 8px', fontSize: '0.95rem' }}>Etiquetas de este documento</h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
                {(file.tags || []).map((tag: any) => (
                  <span key={tag.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 9px', borderRadius: '16px', background: tag.color, color: '#fff', fontSize: '0.8rem' }}>
                    {tag.name}
                    {file.can_write && <button aria-label={`Quitar etiqueta ${tag.name}`} onClick={() => handleRemoveTag(tag.id)} style={{ border: 0, background: 'transparent', color: '#fff', cursor: 'pointer', padding: 0, fontWeight: 700 }}>×</button>}
                  </span>
                ))}
                {!file.tags?.length && <span style={{ color: '#64748b', fontSize: '0.85rem' }}>Este documento todavía no tiene etiquetas.</span>}
              </div>
              {file.can_write && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '22px' }}>
                  <select value={selectedTagId} onChange={e => setSelectedTagId(e.target.value)} style={{ minWidth: '220px', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px' }}>
                    <option value="">Elige una etiqueta existente</option>
                    {tagCatalog.filter(tag => !(file.tags || []).some((applied: any) => applied.id === tag.id)).map(tag => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
                  </select>
                  <button onClick={handleAssignTag} disabled={!selectedTagId} style={{ padding: '8px 12px', border: 0, borderRadius: '6px', color: '#fff', background: '#2563eb', cursor: 'pointer' }}>Agregar etiqueta</button>
                </div>
              )}
              {currentUser && ['admin', 'editor'].includes(currentUser.role) && (
                <section style={{ borderTop: '1px solid #e2e8f0', paddingTop: '16px' }}>
                  <h3 style={{ fontSize: '0.95rem' }}>Administrar catálogo</h3>
                  <form onSubmit={handleCreateTag} style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', margin: '10px 0 16px' }}>
                    <input value={newTagName} onChange={e => setNewTagName(e.target.value)} maxLength={50} placeholder="Nombre de etiqueta" aria-label="Nombre de etiqueta" required style={{ flex: 1, minWidth: '160px', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px' }} />
                    <input type="color" value={newTagColor} onChange={e => setNewTagColor(e.target.value)} aria-label="Color de etiqueta" />
                    <button type="submit" style={{ padding: '8px 12px', border: 0, borderRadius: '6px', color: '#fff', background: '#2563eb', cursor: 'pointer' }}>Crear</button>
                  </form>
                  {tagCatalog.map(tag => (
                    <div key={tag.id} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '8px 0', borderTop: '1px solid #f1f5f9' }}>
                      {editingTagId === tag.id ? (
                        <>
                          <input value={editingTagName} onChange={e => setEditingTagName(e.target.value)} aria-label="Renombrar etiqueta" style={{ flex: 1, padding: '6px', border: '1px solid #cbd5e1', borderRadius: '5px' }} />
                          <input type="color" value={editingTagColor} onChange={e => setEditingTagColor(e.target.value)} aria-label="Nuevo color" />
                          <button onClick={() => handleUpdateTag(tag.id)} style={{ border: 0, background: 'none', color: '#2563eb', cursor: 'pointer' }}>Guardar</button>
                          <button onClick={() => setEditingTagId(null)} style={{ border: 0, background: 'none', color: '#64748b', cursor: 'pointer' }}>Cancelar</button>
                        </>
                      ) : (
                        <>
                          <span style={{ width: '18px', height: '18px', borderRadius: '50%', background: tag.color }} />
                          <span style={{ flex: 1 }}>{tag.name}</span>
                          <button onClick={() => { setEditingTagId(tag.id); setEditingTagName(tag.name); setEditingTagColor(tag.color); }} style={{ border: 0, background: 'none', color: '#2563eb', cursor: 'pointer' }}>Renombrar</button>
                          <button onClick={() => handleDeleteTag(tag.id, tag.name)} style={{ border: 0, background: 'none', color: '#b91c1c', cursor: 'pointer' }}>Eliminar</button>
                        </>
                      )}
                    </div>
                  ))}
                </section>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function FolderAccessModal({ folderId, onClose, showToast }: { folderId: number; onClose: () => void; showToast: (msg: string, t?: any) => void }) {
  const [folder, setFolder] = useState<any>(null);
  const [permissions, setPermissions] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [principalType, setPrincipalType] = useState<'user' | 'role'>('user');
  const [principal, setPrincipal] = useState('');
  const [accessLevel, setAccessLevel] = useState('read');
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      const [permissionData, directoryData] = await Promise.all([
        api.permissions.getFolder(folderId),
        api.users.directory()
      ]);
      setFolder(permissionData.folder);
      setPermissions(permissionData.permissions || []);
      setUsers(directoryData.users || []);
    } catch (error: any) {
      showToast(error.message || 'No se pudieron cargar los accesos de la carpeta.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [folderId]);

  const handleAdd = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!principal) return;
    try {
      await api.permissions.assign({
        folder_id: folderId,
        user_id: principalType === 'user' ? Number(principal) : null,
        role: principalType === 'role' ? principal : null,
        access_level: accessLevel
      });
      setPrincipal('');
      await loadData();
      showToast('El acceso se guardó.');
    } catch (error: any) {
      showToast(error.message || 'No se pudo guardar el acceso.', 'error');
    }
  };

  const changeLevel = async (permissionId: number, level: string) => {
    try {
      await api.permissions.update(permissionId, level);
      await loadData();
      showToast('El nivel de acceso se actualizó.');
    } catch (error: any) {
      showToast(error.message || 'No se pudo actualizar el acceso.', 'error');
    }
  };

  const removeGrant = async (permissionId: number) => {
    if (!window.confirm('¿Quitar este acceso de la carpeta?')) return;
    try {
      await api.permissions.revoke(permissionId);
      await loadData();
      showToast('El acceso se quitó.');
    } catch (error: any) {
      showToast(error.message || 'No se pudo quitar el acceso.', 'error');
    }
  };

  const levelNames: Record<string, string> = { read: 'Puede ver', write: 'Puede editar', admin: 'Puede administrar accesos' };
  const roleNames: Record<string, string> = { admin: 'Administradores', editor: 'Editores', reviewer: 'Revisores', reader: 'Lectores' };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="folder-access-title" style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(15,23,42,0.6)', display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '16px' }}>
      <section style={{ width: '100%', maxWidth: '720px', maxHeight: '90vh', overflowY: 'auto', background: '#fff', borderRadius: '12px', boxShadow: '0 20px 50px rgba(0,0,0,0.2)' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '18px 22px', borderBottom: '1px solid #e2e8f0' }}>
          <div>
            <h2 id="folder-access-title" style={{ margin: 0, fontSize: '1.1rem' }}>Acceso a {folder?.name || 'carpeta'}</h2>
            <p style={{ margin: '6px 0 0', color: '#64748b', fontSize: '0.85rem' }}>Elige quién puede ver, editar o administrar esta carpeta.</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" style={{ border: 0, background: 'none', cursor: 'pointer' }}><X size={20} /></button>
        </header>
        <div style={{ padding: '18px 22px' }}>
          {loading ? <p role="status">Cargando accesos...</p> : (
            <>
              <form onSubmit={handleAdd} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', padding: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', marginBottom: '18px' }}>
                <select value={principalType} onChange={event => { setPrincipalType(event.target.value as 'user' | 'role'); setPrincipal(''); }} aria-label="Tipo de destinatario" style={{ padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px' }}>
                  <option value="user">Una persona</option>
                  <option value="role">Un grupo por rol</option>
                </select>
                <select value={principal} onChange={event => setPrincipal(event.target.value)} aria-label={principalType === 'user' ? 'Selecciona una persona' : 'Selecciona un grupo'} required style={{ padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px' }}>
                  <option value="">{principalType === 'user' ? 'Selecciona una persona' : 'Selecciona un grupo'}</option>
                  {principalType === 'user'
                    ? users.map(user => <option key={user.id} value={user.id}>{user.full_name} (@{user.username})</option>)
                    : Object.entries(roleNames).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
                </select>
                <select value={accessLevel} onChange={event => setAccessLevel(event.target.value)} aria-label="Nivel de acceso" style={{ padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px' }}>
                  {Object.entries(levelNames).map(([level, label]) => <option key={level} value={level}>{label}</option>)}
                </select>
                <button type="submit" style={{ padding: '8px 12px', border: 0, borderRadius: '6px', color: '#fff', background: '#2563eb', fontWeight: 600, cursor: 'pointer' }}>Agregar acceso</button>
              </form>

              <h3 style={{ fontSize: '0.95rem', marginBottom: '8px' }}>Accesos de esta carpeta y heredados</h3>
              {!permissions.length ? <p style={{ color: '#64748b', fontSize: '0.85rem' }}>No hay accesos asignados en esta carpeta ni en sus carpetas superiores.</p> : (
                <div style={{ display: 'grid', gap: '8px' }}>
                  {permissions.map(permission => (
                    <div key={permission.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', alignItems: 'center', padding: '10px', border: '1px solid #e2e8f0', borderRadius: '7px' }}>
                      <div>
                        <strong style={{ fontSize: '0.85rem' }}>{permission.user_id ? `${permission.user_name} (@${permission.username})` : roleNames[permission.role] || permission.role}</strong>
                        <div style={{ color: '#64748b', fontSize: '0.75rem', marginTop: '3px' }}>
                          {permission.inherited ? `Heredado de “${permission.source_folder_name}”` : 'Asignado a esta carpeta'}
                        </div>
                      </div>
                      {permission.inherited ? (
                        <span style={{ color: '#475569', fontSize: '0.8rem' }}>{levelNames[permission.access_level]}</span>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <select value={permission.access_level} aria-label={`Acceso de ${permission.user_name || roleNames[permission.role]}`} onChange={event => changeLevel(permission.id, event.target.value)} style={{ padding: '6px', border: '1px solid #cbd5e1', borderRadius: '5px' }}>
                            {Object.entries(levelNames).map(([level, label]) => <option key={level} value={level}>{label}</option>)}
                          </select>
                          <button onClick={() => removeGrant(permission.id)} aria-label="Quitar acceso" title="Quitar acceso" style={{ border: 0, background: 'none', color: '#b91c1c', cursor: 'pointer' }}><Trash2 size={16} /></button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function PreviewModal({ file, onClose }: { file: { id: number; name: string; mimeType?: string }; onClose: () => void }) {
  const isImage = file.mimeType?.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(file.name);
  const isPdf = file.mimeType === 'application/pdf' || /\.pdf$/i.test(file.name);
  const [previewSource, setPreviewSource] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setPreviewSource(null);
    setPreviewError(null);
    api.files.previewUrl(file.id).then(url => {
      if (!active) {
        URL.revokeObjectURL(url);
        return;
      }
      objectUrl = url;
      setPreviewSource(url);
    }).catch(error => {
      if (active) setPreviewError(error.message || 'No se pudo cargar la vista previa.');
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id]);

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="preview-dialog-title" style={{
      position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.7)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '20px'
    }}>
      <div style={{ backgroundColor: '#ffffff', borderRadius: '12px', width: '100%', maxWidth: '900px', height: '80vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 id="preview-dialog-title" style={{ fontSize: '1rem', fontWeight: 600 }}>Vista previa: {file.name}</h3>
          <button onClick={onClose} aria-label="Cerrar modal" style={{ border: 'none', background: 'none', cursor: 'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ flex: 1, backgroundColor: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'auto' }}>
          {previewError ? (
            <p role="alert" style={{ color: '#b91c1c', padding: '24px', textAlign: 'center' }}>{previewError}</p>
          ) : !previewSource ? (
            <p role="status" style={{ color: '#475569' }}>Cargando vista previa...</p>
          ) : isImage ? (
            <img src={previewSource} alt={file.name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
          ) : isPdf ? (
            <iframe src={previewSource} title={file.name} style={{ width: '100%', height: '100%', border: 'none' }} />
          ) : (
            <p role="alert" style={{ color: '#475569', padding: '24px' }}>La vista previa solo está disponible para PDF e imágenes.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function TrashView({ onRestored, showToast }: { onRestored: () => void; showToast: (message: string, type?: any) => void }) {
  const [trashItems, setTrashItems] = useState<any[]>([]);

  useEffect(() => {
    loadTrash();
  }, []);

  const loadTrash = async () => {
    try {
      const data = await api.trash.list();
      setTrashItems(data.trash || []);
    } catch {}
  };

  const handleRestore = async (id: number) => {
    try {
      await api.trash.restore(id);
      onRestored();
      loadTrash();
    } catch (err: any) {
      showToast(err.message || 'No se pudo restaurar el elemento. Inténtalo nuevamente.', 'error');
    }
  };

  const handleEmpty = async () => {
    if (!window.confirm('¿Vaciar toda la papelera permanentemente?')) return;
    try {
      await api.trash.empty();
      loadTrash();
    } catch (err: any) {
      showToast(err.message || 'No se pudo vaciar la papelera. Inténtalo nuevamente.', 'error');
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700 }}>Papelera de Reciclaje (RF-10)</h2>
          <p style={{ fontSize: '0.85rem', color: '#64748b' }}>
            Los archivos eliminados se conservan durante el periodo de retención con todo su historial.
          </p>
        </div>
        {trashItems.length > 0 && (
          <button
            onClick={handleEmpty}
            style={{ padding: '8px 16px', backgroundColor: '#ef4444', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }}
          >
            Vaciar papelera
          </button>
        )}
      </div>

      {trashItems.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px', backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
          <Trash2 size={40} style={{ color: '#cbd5e1', margin: '0 auto 8px' }} />
          <p style={{ color: '#64748b' }}>La papelera está vacía.</p>
        </div>
      ) : (
        <div style={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
            <thead style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
              <tr>
                <th style={{ padding: '12px 16px' }}>Nombre</th>
                <th style={{ padding: '12px 16px' }}>Fecha eliminación</th>
                <th style={{ padding: '12px 16px' }}>Versiones conservadas</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Acción</th>
              </tr>
            </thead>
            <tbody>
              {trashItems.map(item => (
                <tr key={item.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '12px 16px', fontWeight: 600 }}>{item.name}</td>
                  <td style={{ padding: '12px 16px', color: '#64748b' }}>{new Date(item.deleted_at).toLocaleString('es-ES')}</td>
                  <td style={{ padding: '12px 16px', color: '#64748b' }}>{item.total_versions} versiones</td>
                  <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                    <button
                      onClick={() => handleRestore(item.id)}
                      style={{ padding: '4px 10px', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 600 }}
                    >
                      Restaurar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AdminView({ tab, setTab, showToast }: { tab: string; setTab: (t: any) => void; showToast: (msg: string, t?: any) => void }) {
  const [users, setUsers] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [backups, setBackups] = useState<any[]>([]);

  useEffect(() => {
    if (tab === 'users') loadUsers();
    if (tab === 'audit') loadAudit();
    if (tab === 'backups') loadBackups();
  }, [tab]);

  const loadUsers = async () => {
    try {
      const data = await api.users.list();
      setUsers(data.users || []);
    } catch {}
  };

  const loadAudit = async () => {
    try {
      const data = await api.audit.list({ limit: 100 });
      setAuditLogs(data.logs || []);
    } catch {}
  };

  const loadBackups = async () => {
    try {
      const data = await api.backups.list();
      setBackups(data.backups || []);
    } catch {}
  };

  const handleCreateBackup = async () => {
    try {
      showToast('Generando respaldo sincronizado de base de datos y archivos...');
      await api.backups.create();
      showToast('Respaldo generado con éxito.');
      loadBackups();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleRestoreBackup = async (id: number) => {
    if (!window.confirm('¿Restaurar el sistema a este punto de respaldo? Esta acción restablecerá el estado exacto de la base de datos y los archivos.')) return;
    try {
      showToast('Restaurando sistema...');
      await api.backups.restore(id);
      showToast('Sistema restaurado con éxito.');
      window.location.reload();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div>
      <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '16px' }}>Panel de Administración (Sec 6.7)</h2>
      <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid #e2e8f0', marginBottom: '20px' }}>
        <button
          onClick={() => setTab('users')}
          style={{ padding: '10px 16px', border: 'none', background: 'none', fontWeight: tab === 'users' ? 700 : 500, color: tab === 'users' ? '#2563eb' : '#64748b', borderBottom: tab === 'users' ? '2px solid #2563eb' : 'none', cursor: 'pointer' }}
        >
          Usuarios y Roles (RF-02)
        </button>
        <button
          onClick={() => setTab('audit')}
          style={{ padding: '10px 16px', border: 'none', background: 'none', fontWeight: tab === 'audit' ? 700 : 500, color: tab === 'audit' ? '#2563eb' : '#64748b', borderBottom: tab === 'audit' ? '2px solid #2563eb' : 'none', cursor: 'pointer' }}
        >
          Bitácora de Auditoría (RF-11)
        </button>
        <button
          onClick={() => setTab('backups')}
          style={{ padding: '10px 16px', border: 'none', background: 'none', fontWeight: tab === 'backups' ? 700 : 500, color: tab === 'backups' ? '#2563eb' : '#64748b', borderBottom: tab === 'backups' ? '2px solid #2563eb' : 'none', cursor: 'pointer' }}
        >
          Respaldos y Recuperación (RF-21)
        </button>
      </div>

      {tab === 'users' && (
        <div style={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
            <thead style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
              <tr>
                <th style={{ padding: '12px 16px' }}>Nombre</th>
                <th style={{ padding: '12px 16px' }}>Usuario</th>
                <th style={{ padding: '12px 16px' }}>Correo</th>
                <th style={{ padding: '12px 16px' }}>Rol asignado</th>
                <th style={{ padding: '12px 16px' }}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '12px 16px', fontWeight: 600 }}>{u.full_name}</td>
                  <td style={{ padding: '12px 16px' }}>{u.username}</td>
                  <td style={{ padding: '12px 16px', color: '#64748b' }}>{u.email}</td>
                  <td style={{ padding: '12px 16px' }}>
                    <span style={{ padding: '2px 8px', borderRadius: '4px', backgroundColor: '#eff6ff', color: '#2563eb', fontWeight: 600, textTransform: 'capitalize' }}>
                      {u.role}
                    </span>
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <span style={{ color: u.is_active ? '#059669' : '#dc2626', fontWeight: 600 }}>
                      {u.is_active ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'audit' && (
        <div style={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.8rem' }}>
            <thead style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
              <tr>
                <th style={{ padding: '10px 14px' }}>Fecha</th>
                <th style={{ padding: '10px 14px' }}>Usuario</th>
                <th style={{ padding: '10px 14px' }}>Acción</th>
                <th style={{ padding: '10px 14px' }}>Objeto</th>
                <th style={{ padding: '10px 14px' }}>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.map(l => (
                <tr key={l.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '10px 14px', color: '#64748b', whiteSpace: 'nowrap' }}>
                    {new Date(l.created_at).toLocaleString('es-ES')}
                  </td>
                  <td style={{ padding: '10px 14px', fontWeight: 600 }}>{l.user_name}</td>
                  <td style={{ padding: '10px 14px' }}>
                    <span style={{
                      padding: '2px 6px', borderRadius: '4px', fontSize: '0.7rem', fontWeight: 700,
                      backgroundColor: l.action.includes('DENIED') || l.action.includes('FAILED') ? '#fee2e2' : '#f1f5f9',
                      color: l.action.includes('DENIED') || l.action.includes('FAILED') ? '#b91c1c' : '#334155'
                    }}>
                      {l.action}
                    </span>
                  </td>
                  <td style={{ padding: '10px 14px', color: '#475569' }}>{l.object_type} #{l.object_id}</td>
                  <td style={{ padding: '10px 14px', color: '#64748b', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {l.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'backups' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '16px' }}>
            <button
              onClick={handleCreateBackup}
              style={{ padding: '8px 16px', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }}
            >
              + Generar respaldo manual ahora
            </button>
          </div>

          <div style={{ backgroundColor: '#fff', borderRadius: '8px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
              <thead style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                <tr>
                  <th style={{ padding: '12px 16px' }}>Nombre de archivo</th>
                  <th style={{ padding: '12px 16px' }}>Fecha</th>
                  <th style={{ padding: '12px 16px' }}>Tamaño</th>
                  <th style={{ padding: '12px 16px' }}>Estado</th>
                  <th style={{ padding: '12px 16px', textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {backups.map(b => (
                  <tr key={b.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '12px 16px', fontWeight: 600 }}>{b.filename}</td>
                    <td style={{ padding: '12px 16px', color: '#64748b' }}>{new Date(b.created_at).toLocaleString('es-ES')}</td>
                    <td style={{ padding: '12px 16px', color: '#64748b' }}>{(b.size_bytes / 1024).toFixed(1)} KB</td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{ color: b.status === 'success' ? '#059669' : '#dc2626', fontWeight: 600 }}>
                        {b.status === 'success' ? 'Completado' : 'Fallido'}
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                      <button
                        onClick={() => api.backups.download(b.id, b.filename).catch(err => showToast(err.message, 'error'))}
                        style={{ color: '#2563eb', fontWeight: 600, marginRight: '12px', textDecoration: 'none', background: 'none', border: 'none', cursor: 'pointer' }}
                      >
                        Descargar ZIP
                      </button>
                      <button
                        onClick={() => handleRestoreBackup(b.id)}
                        style={{ padding: '4px 10px', backgroundColor: '#d97706', color: '#fff', border: 'none', borderRadius: '4px', fontWeight: 600, cursor: 'pointer' }}
                      >
                        Restaurar sistema
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
