import React, { useEffect, useState } from 'react';
import {
  AlertCircle, CheckCircle, Database, Download, FileText, Folder as FolderIcon,
  History, KeyRound, Lock, Plus, RefreshCw, Search, Settings, Shield,
  Sliders, Trash2, UserCheck, UserPlus, UserX, Users, X
} from 'lucide-react';
import { api } from '../api';
import { AuditLog, BackupItem, Folder, User, UserRole } from '../types';

export type AdminTab = 'overview' | 'users' | 'permissions' | 'audit' | 'backups' | 'config';

interface AdminPanelProps {
  tab: AdminTab;
  setTab: (tab: AdminTab) => void;
  currentUser: User;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  onOpenExplorer: () => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrador',
  editor: 'Editor',
  reviewer: 'Revisor',
  reader: 'Lector'
};

const LEVEL_LABELS: Record<string, string> = {
  read: 'Lectura (ver y descargar)',
  write: 'Escritura (subir, editar, renombrar y restaurar)',
  admin: 'Administración (gestionar permisos de carpeta)'
};

function formatAuditDetail(detail: AuditLog['detail']): { summary: string; resourceName: string | null } {
  if (detail === null || detail === undefined) {
    return { summary: '—', resourceName: null };
  }
  let parsed: Record<string, any> | null = null;
  if (typeof detail === 'string') {
    const trimmed = detail.trim();
    if (!trimmed) return { summary: '—', resourceName: null };
    try {
      const json = JSON.parse(trimmed);
      if (json && typeof json === 'object') parsed = json;
      else return { summary: trimmed, resourceName: null };
    } catch {
      return { summary: trimmed, resourceName: null };
    }
  } else if (typeof detail === 'object') {
    parsed = detail;
  }

  if (!parsed) {
    return { summary: String(detail), resourceName: null };
  }

  const resourceName =
    parsed.fileName ||
    parsed.newName ||
    parsed.name ||
    parsed.folderName ||
    parsed.username ||
    parsed.tagName ||
    null;

  const parts: string[] = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (value === null || value === undefined || value === '') continue;
    const formattedValue = typeof value === 'object' ? JSON.stringify(value) : String(value);
    parts.push(`${key}: ${formattedValue}`);
  }
  return {
    summary: parts.length ? parts.join(' · ') : '—',
    resourceName: resourceName ? String(resourceName) : null
  };
}

function formatObjectLabel(log: AuditLog, resourceName: string | null): string {
  const typeNames: Record<string, string> = {
    file: 'Archivo',
    folder: 'Carpeta',
    version: 'Versión',
    user: 'Usuario',
    permission: 'Permiso',
    folder_permissions: 'Permisos de carpeta',
    auth: 'Sesión',
    authentication: 'Autenticación',
    backup: 'Respaldo',
    comment: 'Comentario',
    review: 'Revisión',
    tag: 'Etiqueta',
    shared_link: 'Enlace compartido',
    trash: 'Papelera',
    endpoint: 'Ruta'
  };
  const label = typeNames[log.object_type] || log.object_type;
  const idPart = log.object_id ? ` #${log.object_id}` : '';
  return resourceName ? `${label}${idPart} (${resourceName})` : `${label}${idPart}`;
}

export function AdminPanel({ tab, setTab, currentUser, showToast, onOpenExplorer }: AdminPanelProps) {
  // Overview & System config state
  const [systemInfo, setSystemInfo] = useState<{
    configuration: any;
    summary: any;
    roleBreakdown?: Array<{ role: UserRole; total: number; active: number }>;
    recentActivity?: AuditLog[];
    recentFiles?: Array<{
      id: number; name: string; updated_at: string; review_status: string;
      folder_name: string | null; version_number: number | null; size_bytes: number | null; author_name: string | null;
    }>;
    latestBackup?: BackupItem & { created_by_name?: string | null } | null;
  } | null>(null);
  const [systemLoading, setSystemLoading] = useState(false);
  const [systemError, setSystemError] = useState<string | null>(null);

  // Users state
  const [users, setUsers] = useState<User[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');
  const [showCreateUserModal, setShowCreateUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);

  // Permissions state
  const [permMode, setPermMode] = useState<'folder' | 'user'>('folder');
  const [allFolders, setAllFolders] = useState<Folder[]>([]);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [folderPerms, setFolderPerms] = useState<any[]>([]);
  const [folderPermsLoading, setFolderPermsLoading] = useState(false);
  const [folderPermsError, setFolderPermsError] = useState<string | null>(null);
  const [grantType, setGrantType] = useState<'user' | 'role'>('user');
  const [grantPrincipal, setGrantPrincipal] = useState('');
  const [grantLevel, setGrantLevel] = useState<'read' | 'write' | 'admin'>('read');
  const [grantDownloadHistory, setGrantDownloadHistory] = useState(true);
  const [selectedPermUserId, setSelectedPermUserId] = useState<string>('');
  const [userPermReport, setUserPermReport] = useState<{ user: any; explicitGrants: any[]; effectiveFolders: any[] } | null>(null);
  const [userPermLoading, setUserPermLoading] = useState(false);
  const [userPermError, setUserPermError] = useState<string | null>(null);

  // Audit state
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditActions, setAuditActions] = useState<string[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditUserFilter, setAuditUserFilter] = useState('');
  const [auditDateFrom, setAuditDateFrom] = useState('');
  const [auditDateTo, setAuditDateTo] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditLimit, setAuditLimit] = useState(25);
  const [auditOffset, setAuditOffset] = useState(0);

  // Backups state
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [backupsError, setBackupsError] = useState<string | null>(null);

  useEffect(() => {
    if (tab === 'overview' || tab === 'config') loadSystemInfo();
    if (tab === 'users') loadUsers();
    if (tab === 'permissions') loadPermissionsBootstrap();
    if (tab === 'audit') {
      loadAudit();
      if (!allUsers.length) loadUsersDirectoryForFilters();
    }
    if (tab === 'backups') loadBackups();
  }, [tab]);

  useEffect(() => {
    if (tab === 'audit') loadAudit();
  }, [auditLimit, auditOffset, auditActionFilter, auditUserFilter]);

  const loadSystemInfo = async () => {
    setSystemLoading(true);
    setSystemError(null);
    try {
      const data = await api.system.config();
      setSystemInfo(data);
    } catch (err: any) {
      setSystemError(err.message || 'No se pudo cargar la configuración del sistema.');
    } finally {
      setSystemLoading(false);
    }
  };

  const loadUsersDirectoryForFilters = async () => {
    try {
      const data = await api.users.list();
      setAllUsers(data.users || []);
    } catch {}
  };

  const loadUsers = async (overrides?: { q?: string; role?: string; is_active?: string }) => {
    setUsersLoading(true);
    setUsersError(null);
    try {
      const data = await api.users.list({
        q: overrides?.q !== undefined ? overrides.q : userSearch,
        role: overrides?.role !== undefined ? overrides.role : userRoleFilter,
        is_active: overrides?.is_active !== undefined ? overrides.is_active : userStatusFilter
      });
      setUsers(data.users || []);
    } catch (err: any) {
      setUsersError(err.message || 'No se pudieron cargar los usuarios.');
    } finally {
      setUsersLoading(false);
    }
  };

  const loadPermissionsBootstrap = async () => {
    setFolderPermsError(null);
    try {
      const [foldersRes, usersRes] = await Promise.all([
        api.folders.list(null, true),
        api.users.list()
      ]);
      const fetchedFolders = foldersRes.folders || [];
      const fetchedUsers = usersRes.users || [];
      setAllFolders(fetchedFolders);
      setAllUsers(fetchedUsers);

      if (!selectedFolderId && fetchedFolders.length > 0) {
        const firstId = String(fetchedFolders[0].id);
        setSelectedFolderId(firstId);
        loadFolderPermissions(Number(firstId));
      } else if (selectedFolderId) {
        loadFolderPermissions(Number(selectedFolderId));
      }

      if (!selectedPermUserId && fetchedUsers.length > 0) {
        const defaultUser = fetchedUsers.find((u: User) => u.role !== 'admin') || fetchedUsers[0];
        setSelectedPermUserId(String(defaultUser.id));
        loadUserPermissions(Number(defaultUser.id));
      } else if (selectedPermUserId) {
        loadUserPermissions(Number(selectedPermUserId));
      }
    } catch (err: any) {
      setFolderPermsError(err.message || 'No se pudo cargar la información de permisos.');
    }
  };

  const loadFolderPermissions = async (folderId: number) => {
    if (!folderId) return;
    setFolderPermsLoading(true);
    setFolderPermsError(null);
    try {
      const data = await api.permissions.getFolder(folderId);
      setFolderPerms(data.permissions || []);
    } catch (err: any) {
      setFolderPermsError(err.message || 'Error al consultar permisos de la carpeta.');
    } finally {
      setFolderPermsLoading(false);
    }
  };

  const loadUserPermissions = async (userId: number) => {
    if (!userId) return;
    setUserPermLoading(true);
    setUserPermError(null);
    try {
      const data = await api.permissions.getUser(userId);
      setUserPermReport(data);
    } catch (err: any) {
      setUserPermError(err.message || 'Error al consultar permisos del usuario.');
    } finally {
      setUserPermLoading(false);
    }
  };

  const loadAudit = async (overrideOffset?: number) => {
    setAuditLoading(true);
    setAuditError(null);
    const effectiveOffset = overrideOffset !== undefined ? overrideOffset : auditOffset;
    try {
      const data = await api.audit.list({
        action: auditActionFilter || undefined,
        user_id: auditUserFilter || undefined,
        date_from: auditDateFrom || undefined,
        date_to: auditDateTo || undefined,
        q: auditSearch.trim() || undefined,
        limit: auditLimit,
        offset: effectiveOffset
      });
      setAuditLogs(Array.isArray(data.logs) ? data.logs : []);
      setAuditTotal(Number(data.total || 0));
      if (Array.isArray(data.actions)) {
        setAuditActions(data.actions);
      }
    } catch (err: any) {
      setAuditError(err.message || 'No se pudo consultar la bitácora de auditoría.');
      setAuditLogs([]);
    } finally {
      setAuditLoading(false);
    }
  };

  const loadBackups = async () => {
    setBackupsLoading(true);
    setBackupsError(null);
    try {
      const data = await api.backups.list();
      setBackups(data.backups || []);
    } catch (err: any) {
      setBackupsError(err.message || 'No se pudieron consultar los respaldos.');
    } finally {
      setBackupsLoading(false);
    }
  };

  const handleToggleUserActive = async (target: User) => {
    const isCurrentlyActive = Number(target.is_active) === 1;
    const actionText = isCurrentlyActive ? 'desactivar' : 'reactivar';
    if (!window.confirm(`¿Desea ${actionText} la cuenta de ${target.full_name || target.username}?`)) return;
    try {
      await api.users.update(target.id, { is_active: !isCurrentlyActive });
      showToast(`Cuenta ${isCurrentlyActive ? 'desactivada' : 'reactivada'} correctamente.`);
      loadUsers();
    } catch (err: any) {
      showToast(err.message || 'No se pudo actualizar el estado del usuario.', 'error');
    }
  };

  const handleAssignPermission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFolderId || !grantPrincipal) return;
    try {
      await api.permissions.assign({
        folder_id: Number(selectedFolderId),
        user_id: grantType === 'user' ? Number(grantPrincipal) : null,
        role: grantType === 'role' ? grantPrincipal : null,
        access_level: grantLevel,
        can_download_history: grantDownloadHistory
      });
      setGrantPrincipal('');
      showToast('Permiso guardado correctamente.');
      await loadFolderPermissions(Number(selectedFolderId));
      if (selectedPermUserId) await loadUserPermissions(Number(selectedPermUserId));
    } catch (err: any) {
      showToast(err.message || 'No se pudo guardar el permiso.', 'error');
    }
  };

  const handleUpdatePermission = async (permId: number, level: string, canDownload: boolean) => {
    try {
      await api.permissions.update(permId, level, canDownload);
      showToast('Permiso actualizado.');
      if (selectedFolderId) await loadFolderPermissions(Number(selectedFolderId));
      if (selectedPermUserId) await loadUserPermissions(Number(selectedPermUserId));
    } catch (err: any) {
      showToast(err.message || 'No se pudo actualizar el permiso.', 'error');
    }
  };

  const handleRevokePermission = async (permId: number) => {
    if (!window.confirm('¿Revocar este permiso de acceso?')) return;
    try {
      await api.permissions.revoke(permId);
      showToast('Permiso revocado.');
      if (selectedFolderId) await loadFolderPermissions(Number(selectedFolderId));
      if (selectedPermUserId) await loadUserPermissions(Number(selectedPermUserId));
    } catch (err: any) {
      showToast(err.message || 'No se pudo revocar el permiso.', 'error');
    }
  };

  const handleCreateBackup = async () => {
    try {
      showToast('Generando respaldo sincronizado de base de datos y archivos...');
      await api.backups.create();
      showToast('Respaldo generado con éxito.');
      loadBackups();
    } catch (err: any) {
      showToast(err.message || 'No se pudo generar el respaldo.', 'error');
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
      showToast(err.message || 'No se pudo restaurar el respaldo.', 'error');
    }
  };

  const tabButtonStyle = (active: boolean): React.CSSProperties => ({
    padding: '10px 14px',
    border: 'none',
    background: 'none',
    fontWeight: active ? 700 : 500,
    color: active ? 'var(--primary-text)' : 'var(--text-muted)',
    borderBottom: active ? '2px solid var(--primary)' : '2px solid transparent',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    fontSize: '0.875rem',
    whiteSpace: 'nowrap'
  });

  const cardStyle: React.CSSProperties = {
    backgroundColor: 'var(--bg-surface)',
    borderRadius: '10px',
    border: '1px solid var(--border)',
    boxShadow: 'var(--shadow-sm)'
  };

  const totalPages = Math.max(1, Math.ceil(auditTotal / auditLimit));
  const currentPage = Math.floor(auditOffset / auditLimit) + 1;

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
        <div>
          <h2 style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--text-main)' }}>Panel de Administración</h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Gestión centralizada de usuarios, roles, permisos, auditoría, respaldos y configuración.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenExplorer}
          style={{
            display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px',
            borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-main)', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer'
          }}
        >
          <FolderIcon size={16} /> Ir a Archivos y Carpetas
        </button>
      </div>

      {/* Admin Tabs */}
      <div style={{ display: 'flex', overflowX: 'auto', gap: '4px', borderBottom: '1px solid var(--border)', marginBottom: '20px' }}>
        <button type="button" onClick={() => setTab('overview')} style={tabButtonStyle(tab === 'overview')}>
          <Sliders size={15} /> Panel principal
        </button>
        <button type="button" onClick={() => setTab('users')} style={tabButtonStyle(tab === 'users')}>
          <Users size={15} /> Usuarios y Roles
        </button>
        <button type="button" onClick={() => setTab('permissions')} style={tabButtonStyle(tab === 'permissions')}>
          <KeyRound size={15} /> Permisos por Carpeta
        </button>
        <button type="button" onClick={() => setTab('audit')} style={tabButtonStyle(tab === 'audit')}>
          <History size={15} /> Bitácora de Auditoría
        </button>
        <button type="button" onClick={() => setTab('backups')} style={tabButtonStyle(tab === 'backups')}>
          <Database size={15} /> Respaldos y Restauración
        </button>
        <button type="button" onClick={() => setTab('config')} style={tabButtonStyle(tab === 'config')}>
          <Settings size={15} /> Configuración
        </button>
      </div>

      {/* 1. OVERVIEW TAB */}
      {tab === 'overview' && (
        <div>
          {systemLoading && <p role="status" style={{ color: 'var(--text-muted)', padding: '20px 0' }}>Cargando resumen administrativo...</p>}
          {systemError && (
            <div role="alert" style={{ padding: '12px 16px', backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', border: '1px solid var(--danger-border)', borderRadius: '8px', marginBottom: '16px' }}>
              {systemError}
            </div>
          )}
          {systemInfo && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '14px', marginBottom: '24px' }}>
              {[
                { label: 'Usuarios activos', value: `${systemInfo.summary.activeUsers} / ${systemInfo.summary.totalUsers}`, icon: <Users size={18} /> },
                { label: 'Carpetas activas', value: systemInfo.summary.activeFolders, icon: <FolderIcon size={18} /> },
                { label: 'Documentos activos', value: systemInfo.summary.activeFiles, icon: <FileText size={18} /> },
                { label: 'Versiones inmutables', value: systemInfo.summary.totalVersions, icon: <History size={18} /> },
                { label: 'Respaldos exitosos', value: systemInfo.summary.successfulBackups, icon: <Database size={18} /> },
                { label: 'Eventos en bitácora', value: systemInfo.summary.totalAuditLogs, icon: <Shield size={18} /> }
              ].map((stat, idx) => (
                <div key={idx} style={{ ...cardStyle, padding: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--primary-text)', marginBottom: '6px' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)' }}>{stat.label}</span>
                    {stat.icon}
                  </div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-main)' }}>{stat.value}</div>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px', marginBottom: '24px' }}>
            {[
              { title: 'Gestión de Usuarios y Roles', desc: 'Crear cuentas, editar datos, cambiar roles y activar o desactivar accesos.', target: 'users' as AdminTab, btn: 'Administrar usuarios' },
              { title: 'Permisos por Carpeta y Usuario', desc: 'Definir accesos de lectura, escritura, administración y descarga de historial.', target: 'permissions' as AdminTab, btn: 'Gestionar permisos' },
              { title: 'Bitácora de Auditoría', desc: 'Consultar el historial inmutable de accesos, cambios y eventos de seguridad.', target: 'audit' as AdminTab, btn: 'Ver bitácora' },
              { title: 'Respaldos y Restauración', desc: 'Crear copias sincronizadas de PostgreSQL y binarios, y restaurar puntos previos.', target: 'backups' as AdminTab, btn: 'Gestionar respaldos' },
              { title: 'Configuración del Sistema', desc: 'Revisar límites de subida, tiempo de bloqueos, retención en papelera y servicios.', target: 'config' as AdminTab, btn: 'Ver configuración' }
            ].map(item => (
              <div key={item.target} style={{ ...cardStyle, padding: '18px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '12px' }}>
                <div>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '6px' }}>{item.title}</h3>
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{item.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab(item.target)}
                  style={{
                    alignSelf: 'flex-start', padding: '7px 14px', borderRadius: '6px', border: 'none',
                    backgroundColor: 'var(--primary)', color: '#ffffff', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer'
                  }}
                >
                  {item.btn}
                </button>
              </div>
            ))}
          </div>

          {systemInfo && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
              {/* Role breakdown & Latest Backup */}
              <div style={{ ...cardStyle, padding: '18px' }}>
                <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '12px' }}>
                  Distribución de Roles y Último Respaldo
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
                  {(systemInfo.roleBreakdown || []).length === 0 ? (
                    <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Sin roles registrados.</span>
                  ) : (
                    (systemInfo.roleBreakdown || []).map(rb => (
                      <div key={rb.role} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem', padding: '6px 10px', borderRadius: '6px', backgroundColor: 'var(--bg-surface-alt)' }}>
                        <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{ROLE_LABELS[rb.role] || rb.role}</span>
                        <span style={{ color: 'var(--text-muted)' }}>{rb.active} activos / {rb.total} total</span>
                      </div>
                    ))
                  )}
                </div>
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px' }}>Estado del último respaldo</div>
                  {systemInfo.latestBackup ? (
                    <div style={{ fontSize: '0.83rem', color: 'var(--text-main)' }}>
                      <span style={{ fontWeight: 600 }}>{systemInfo.latestBackup.filename}</span>{' '}
                      <span style={{
                        padding: '1px 7px', borderRadius: '8px', fontSize: '0.72rem', fontWeight: 600,
                        backgroundColor: systemInfo.latestBackup.status === 'success' ? 'var(--success-bg)' : 'var(--warning-bg)',
                        color: systemInfo.latestBackup.status === 'success' ? 'var(--success-text)' : 'var(--warning-text)'
                      }}>
                        {systemInfo.latestBackup.status}
                      </span>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                        {new Date(systemInfo.latestBackup.created_at).toLocaleString()} · {Math.round((systemInfo.latestBackup.size_bytes || 0) / 1024)} KB
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Aún no se ha ejecutado ningún respaldo.</div>
                  )}
                </div>
              </div>

              {/* Recently modified files */}
              <div style={{ ...cardStyle, padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)' }}>Documentos Modificados Recientemente</h3>
                  <button type="button" onClick={onOpenExplorer} style={{ border: 'none', background: 'none', color: 'var(--primary-text)', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}>
                    Abrir explorador
                  </button>
                </div>
                {(systemInfo.recentFiles || []).length === 0 ? (
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>No hay documentos registrados aún.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {(systemInfo.recentFiles || []).map(rf => (
                      <div key={rf.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', fontSize: '0.82rem', borderBottom: '1px solid var(--border)', paddingBottom: '6px' }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rf.name}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            {rf.folder_name || 'Raíz'} · v{rf.version_number ?? 1} · {rf.author_name || 'Sistema'}
                          </div>
                        </div>
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                          {new Date(rf.updated_at).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent audit activity */}
              <div style={{ ...cardStyle, padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)' }}>Actividad Reciente</h3>
                  <button type="button" onClick={() => setTab('audit')} style={{ border: 'none', background: 'none', color: 'var(--primary-text)', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}>
                    Ver bitácora
                  </button>
                </div>
                {(systemInfo.recentActivity || []).length === 0 ? (
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>No hay eventos en bitácora.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {(systemInfo.recentActivity || []).map(act => {
                      const formatted = formatAuditDetail(act.detail);
                      return (
                        <div key={act.id} style={{ fontSize: '0.81rem', borderBottom: '1px solid var(--border)', paddingBottom: '6px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                            <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{act.action}</span>
                            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>{new Date(act.created_at).toLocaleString()}</span>
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            {act.user_name || 'Sistema'} · {formatObjectLabel(act, formatted.resourceName)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. USERS TAB */}
      {tab === 'users' && (
        <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <form
              onSubmit={e => { e.preventDefault(); loadUsers(); }}
              style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', flex: 1 }}
            >
              <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: '320px' }}>
                <Search size={16} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  value={userSearch}
                  onChange={e => setUserSearch(e.target.value)}
                  placeholder="Buscar por nombre, usuario o correo..."
                  aria-label="Buscar usuarios"
                  style={{ width: '100%', padding: '8px 10px 8px 34px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.85rem' }}
                />
              </div>
              <select
                value={userRoleFilter}
                onChange={e => { setUserRoleFilter(e.target.value); loadUsers({ role: e.target.value }); }}
                aria-label="Filtrar por rol"
                style={{ padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.85rem' }}
              >
                <option value="">Todos los roles</option>
                <option value="admin">Administrador</option>
                <option value="editor">Editor</option>
                <option value="reviewer">Revisor</option>
                <option value="reader">Lector</option>
              </select>
              <select
                value={userStatusFilter}
                onChange={e => { setUserStatusFilter(e.target.value); loadUsers({ is_active: e.target.value }); }}
                aria-label="Filtrar por estado"
                style={{ padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.85rem' }}
              >
                <option value="">Todos los estados</option>
                <option value="1">Activos</option>
                <option value="0">Inactivos</option>
              </select>
              <button
                type="submit"
                style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface-alt)', color: 'var(--text-main)', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}
              >
                Filtrar
              </button>
            </form>

            <button
              type="button"
              onClick={() => setShowCreateUserModal(true)}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px',
                borderRadius: '6px', border: 'none', backgroundColor: 'var(--primary)', color: '#ffffff',
                fontWeight: 600, fontSize: '0.875rem', cursor: 'pointer'
              }}
            >
              <UserPlus size={16} /> Nuevo usuario
            </button>
          </div>

          {usersError && (
            <div role="alert" style={{ padding: '12px 16px', backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', border: '1px solid var(--danger-border)', borderRadius: '8px', marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{usersError}</span>
              <button type="button" onClick={() => loadUsers()} style={{ padding: '4px 10px', borderRadius: '4px', border: '1px solid var(--danger-border)', background: 'transparent', color: 'var(--danger-text)', cursor: 'pointer' }}>Reintentar</button>
            </div>
          )}

          {usersLoading ? (
            <div style={{ ...cardStyle, padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
              <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 8px', color: 'var(--primary)' }} />
              <p>Cargando usuarios...</p>
            </div>
          ) : users.length === 0 ? (
            <div style={{ ...cardStyle, padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
              No se encontraron usuarios con los criterios indicados.
            </div>
          ) : (
            <div style={{ ...cardStyle, overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
                <thead style={{ backgroundColor: 'var(--bg-surface-alt)', borderBottom: '1px solid var(--border)' }}>
                  <tr>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>Nombre</th>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>Usuario</th>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>Correo</th>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>Rol</th>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>Estado</th>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>Actividad</th>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)', textAlign: 'right' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(u => {
                    const active = Number(u.is_active) === 1;
                    const isSelf = Number(u.id) === Number(currentUser.id);
                    return (
                      <tr key={u.id} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text-main)' }}>
                          {u.full_name} {isSelf && <span style={{ fontSize: '0.7rem', color: 'var(--primary-text)' }}>(Tú)</span>}
                        </td>
                        <td style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>@{u.username}</td>
                        <td style={{ padding: '12px 16px', color: 'var(--text-muted)' }}>{u.email}</td>
                        <td style={{ padding: '12px 16px' }}>
                          <span style={{ padding: '3px 8px', borderRadius: '4px', backgroundColor: 'var(--primary-light)', color: 'var(--primary-text)', fontWeight: 600, fontSize: '0.78rem' }}>
                            {ROLE_LABELS[u.role] || u.role}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span style={{
                            padding: '2px 8px', borderRadius: '10px', fontSize: '0.75rem', fontWeight: 600,
                            backgroundColor: active ? 'var(--success-bg)' : 'var(--danger-bg)',
                            color: active ? 'var(--success-text)' : 'var(--danger-text)'
                          }}>
                            {active ? 'Activo' : 'Inactivo'}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          <div>{u.versions_count ?? 0} vers. · {u.audit_count ?? 0} ev.</div>
                          <div style={{ fontSize: '0.72rem' }}>
                            {u.last_login_at ? `Últ. acceso: ${new Date(u.last_login_at).toLocaleDateString()}` : 'Sin accesos'}
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button
                            type="button"
                            onClick={() => setEditingUser(u)}
                            style={{ padding: '5px 10px', marginRight: '8px', borderRadius: '5px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-main)', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={isSelf && active}
                            onClick={() => handleToggleUserActive(u)}
                            title={isSelf && active ? 'No puede desactivar su propia cuenta en sesión' : active ? 'Desactivar cuenta' : 'Reactivar cuenta'}
                            style={{
                              padding: '5px 10px', borderRadius: '5px', border: '1px solid',
                              borderColor: active ? 'var(--danger-border)' : 'var(--success-border)',
                              backgroundColor: active ? 'var(--danger-bg)' : 'var(--success-bg)',
                              color: active ? 'var(--danger-text)' : 'var(--success-text)',
                              fontSize: '0.8rem', fontWeight: 600,
                              cursor: isSelf && active ? 'not-allowed' : 'pointer',
                              opacity: isSelf && active ? 0.55 : 1
                            }}
                          >
                            {active ? 'Desactivar' : 'Activar'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {showCreateUserModal && (
            <CreateUserModal
              onClose={() => setShowCreateUserModal(false)}
              onCreated={() => {
                setShowCreateUserModal(false);
                showToast('Usuario creado correctamente.');
                loadUsers();
              }}
            />
          )}

          {editingUser && (
            <EditUserModal
              user={editingUser}
              isSelf={Number(editingUser.id) === Number(currentUser.id)}
              onClose={() => setEditingUser(null)}
              onUpdated={() => {
                setEditingUser(null);
                showToast('Usuario actualizado correctamente.');
                loadUsers();
              }}
            />
          )}
        </div>
      )}

      {/* 3. PERMISSIONS TAB */}
      {tab === 'permissions' && (
        <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
            <button
              type="button"
              onClick={() => setPermMode('folder')}
              style={{
                padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border-strong)', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem',
                backgroundColor: permMode === 'folder' ? 'var(--primary)' : 'var(--bg-surface)',
                color: permMode === 'folder' ? '#ffffff' : 'var(--text-main)'
              }}
            >
              Gestionar por Carpeta
            </button>
            <button
              type="button"
              onClick={() => setPermMode('user')}
              style={{
                padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border-strong)', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem',
                backgroundColor: permMode === 'user' ? 'var(--primary)' : 'var(--bg-surface)',
                color: permMode === 'user' ? '#ffffff' : 'var(--text-main)'
              }}
            >
              Consultar por Usuario
            </button>
          </div>

          {permMode === 'folder' && (
            <div style={{ ...cardStyle, padding: '20px' }}>
              <div style={{ marginBottom: '16px' }}>
                <label htmlFor="admin-perm-folder" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  1. Seleccionar carpeta
                </label>
                <select
                  id="admin-perm-folder"
                  value={selectedFolderId}
                  onChange={e => {
                    setSelectedFolderId(e.target.value);
                    if (e.target.value) loadFolderPermissions(Number(e.target.value));
                  }}
                  style={{ width: '100%', maxWidth: '420px', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.875rem' }}
                >
                  {!allFolders.length && <option value="">No hay carpetas creadas</option>}
                  {allFolders.map(f => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.files_count ?? 0} archivos)
                    </option>
                  ))}
                </select>
              </div>

              {selectedFolderId && (
                <>
                  <form
                    onSubmit={handleAssignPermission}
                    style={{
                      padding: '14px', borderRadius: '8px', backgroundColor: 'var(--bg-surface-alt)',
                      border: '1px solid var(--border)', marginBottom: '20px', display: 'grid', gap: '10px'
                    }}
                  >
                    <strong style={{ fontSize: '0.875rem', color: 'var(--text-main)' }}>2. Asignar o actualizar acceso</strong>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px' }}>
                      <select
                        value={grantType}
                        onChange={e => { setGrantType(e.target.value as 'user' | 'role'); setGrantPrincipal(''); }}
                        aria-label="Tipo de destinatario"
                        style={{ padding: '8px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.85rem' }}
                      >
                        <option value="user">Usuario específico</option>
                        <option value="role">Rol completo</option>
                      </select>

                      <select
                        value={grantPrincipal}
                        onChange={e => setGrantPrincipal(e.target.value)}
                        required
                        aria-label={grantType === 'user' ? 'Seleccionar usuario' : 'Seleccionar rol'}
                        style={{ padding: '8px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.85rem' }}
                      >
                        <option value="">{grantType === 'user' ? 'Selecciona un usuario...' : 'Selecciona un rol...'}</option>
                        {grantType === 'user'
                          ? allUsers.filter(u => Number(u.is_active) === 1).map(u => (
                              <option key={u.id} value={u.id}>{u.full_name} (@{u.username} · {ROLE_LABELS[u.role]})</option>
                            ))
                          : (Object.keys(ROLE_LABELS) as UserRole[]).map(r => (
                              <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                            ))}
                      </select>

                      <select
                        value={grantLevel}
                        onChange={e => setGrantLevel(e.target.value as any)}
                        aria-label="Nivel de permiso"
                        style={{ padding: '8px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.85rem' }}
                      >
                        <option value="read">Lectura</option>
                        <option value="write">Escritura</option>
                        <option value="admin">Administración</option>
                      </select>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={grantDownloadHistory}
                          onChange={e => setGrantDownloadHistory(e.target.checked)}
                        />
                        Permitir descargar versiones anteriores en esta carpeta
                      </label>
                      <button
                        type="submit"
                        style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', backgroundColor: 'var(--primary)', color: '#fff', fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer' }}
                      >
                        Guardar permiso
                      </button>
                    </div>
                  </form>

                  <h3 style={{ fontSize: '0.95rem', fontWeight: 700, marginBottom: '10px', color: 'var(--text-main)' }}>
                    Permisos asignados (directos y heredados)
                  </h3>
                  {folderPermsError && <p role="alert" style={{ color: 'var(--danger-text)', marginBottom: '10px' }}>{folderPermsError}</p>}
                  {folderPermsLoading ? (
                    <p role="status" style={{ color: 'var(--text-muted)' }}>Cargando permisos...</p>
                  ) : folderPerms.length === 0 ? (
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      Esta carpeta no tiene restricciones explícitas; aplica el nivel base de cada rol.
                    </p>
                  ) : (
                    <div style={{ display: 'grid', gap: '8px' }}>
                      {folderPerms.map(perm => {
                        const downloadHist = perm.can_download_history === undefined || Number(perm.can_download_history) !== 0;
                        return (
                          <div
                            key={perm.id}
                            style={{
                              display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px',
                              padding: '12px', borderRadius: '8px', border: '1px solid var(--border)', backgroundColor: 'var(--bg-surface)'
                            }}
                          >
                            <div>
                              <div style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--text-main)' }}>
                                {perm.user_id ? `${perm.user_name} (@${perm.username})` : `Rol: ${ROLE_LABELS[perm.role as UserRole] || perm.role}`}
                              </div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                                {perm.inherited ? `Heredado de "${perm.source_folder_name}"` : 'Asignado directamente a esta carpeta'}
                                {' · '}
                                {downloadHist ? 'Descarga historial permitida' : 'Solo consulta historial (sin descarga de versiones previas)'}
                              </div>
                            </div>

                            {perm.inherited ? (
                              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                                {LEVEL_LABELS[perm.access_level] || perm.access_level}
                              </span>
                            ) : (
                              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                                <select
                                  value={perm.access_level}
                                  onChange={e => handleUpdatePermission(perm.id, e.target.value, downloadHist)}
                                  aria-label="Cambiar nivel de acceso"
                                  style={{ padding: '6px 8px', borderRadius: '5px', border: '1px solid var(--border-strong)', fontSize: '0.8rem' }}
                                >
                                  <option value="read">Lectura</option>
                                  <option value="write">Escritura</option>
                                  <option value="admin">Administración</option>
                                </select>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                                  <input
                                    type="checkbox"
                                    checked={downloadHist}
                                    onChange={e => handleUpdatePermission(perm.id, perm.access_level, e.target.checked)}
                                  />
                                  Historial descargable
                                </label>
                                <button
                                  type="button"
                                  onClick={() => handleRevokePermission(perm.id)}
                                  style={{
                                    padding: '5px 10px', borderRadius: '5px', border: '1px solid var(--danger-border)',
                                    backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer'
                                  }}
                                >
                                  Revocar
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {permMode === 'user' && (
            <div style={{ ...cardStyle, padding: '20px' }}>
              <div style={{ marginBottom: '16px' }}>
                <label htmlFor="admin-perm-user" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Seleccionar usuario para consultar sus permisos
                </label>
                <select
                  id="admin-perm-user"
                  value={selectedPermUserId}
                  onChange={e => {
                    setSelectedPermUserId(e.target.value);
                    if (e.target.value) loadUserPermissions(Number(e.target.value));
                  }}
                  style={{ width: '100%', maxWidth: '420px', padding: '8px 12px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.875rem' }}
                >
                  {allUsers.map(u => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} (@{u.username}) — {ROLE_LABELS[u.role]}
                    </option>
                  ))}
                </select>
              </div>

              {userPermError && <p role="alert" style={{ color: 'var(--danger-text)', marginBottom: '10px' }}>{userPermError}</p>}
              {userPermLoading ? (
                <p role="status" style={{ color: 'var(--text-muted)' }}>Consultando permisos del usuario...</p>
              ) : userPermReport && (
                <div style={{ display: 'grid', gap: '20px' }}>
                  <div>
                    <h3 style={{ fontSize: '0.95rem', fontWeight: 700, marginBottom: '8px', color: 'var(--text-main)' }}>
                      Asignaciones explícitas (directas y por rol "{ROLE_LABELS[userPermReport.user.role as UserRole]}")
                    </h3>
                    {userPermReport.explicitGrants.length === 0 ? (
                      <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>No tiene asignaciones explícitas; se aplican las reglas estándar de su rol.</p>
                    ) : (
                      <div style={{ display: 'grid', gap: '8px' }}>
                        {userPermReport.explicitGrants.map(g => (
                          <div key={g.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: '6px', border: '1px solid var(--border)' }}>
                            <div>
                              <strong style={{ fontSize: '0.85rem', color: 'var(--text-main)' }}>{g.folder_name}</strong>
                              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginLeft: '8px' }}>
                                ({g.grant_source === 'direct' ? 'Asignación directa' : `Por rol ${ROLE_LABELS[g.role as UserRole]}`})
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--primary-text)' }}>
                                {g.access_level === 'read' ? 'Lectura' : g.access_level === 'write' ? 'Escritura' : 'Administración'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRevokePermission(g.id)}
                                style={{ padding: '4px 8px', borderRadius: '4px', border: '1px solid var(--danger-border)', backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', fontSize: '0.75rem', cursor: 'pointer' }}
                              >
                                Revocar
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 style={{ fontSize: '0.95rem', fontWeight: 700, marginBottom: '8px', color: 'var(--text-main)' }}>
                      Acceso efectivo en cada carpeta
                    </h3>
                    <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: '8px' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem' }}>
                        <thead style={{ backgroundColor: 'var(--bg-surface-alt)', borderBottom: '1px solid var(--border)' }}>
                          <tr>
                            <th style={{ padding: '10px 12px', color: 'var(--text-secondary)' }}>Carpeta</th>
                            <th style={{ padding: '10px 12px', color: 'var(--text-secondary)' }}>Acceso efectivo</th>
                            <th style={{ padding: '10px 12px', color: 'var(--text-secondary)' }}>Historial descargable</th>
                          </tr>
                        </thead>
                        <tbody>
                          {userPermReport.effectiveFolders.map(ef => (
                            <tr key={ef.folderId} style={{ borderBottom: '1px solid var(--border)' }}>
                              <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--text-main)' }}>
                                {ef.folderName} {ef.isOwner && <span style={{ fontSize: '0.7rem', color: 'var(--primary-text)' }}>(Propietario)</span>}
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                {ef.accessLevel ? (
                                  <span style={{ padding: '2px 8px', borderRadius: '4px', backgroundColor: 'var(--primary-light)', color: 'var(--primary-text)', fontWeight: 600 }}>
                                    {ef.accessLevel === 'read' ? 'Lectura' : ef.accessLevel === 'write' ? 'Escritura' : 'Administración'}
                                  </span>
                                ) : (
                                  <span style={{ color: 'var(--danger-text)', fontWeight: 600 }}>Sin acceso</span>
                                )}
                              </td>
                              <td style={{ padding: '10px 12px', color: 'var(--text-muted)' }}>
                                {ef.accessLevel ? (ef.canDownloadHistory ? 'Permitido' : 'Restringido') : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 4. AUDIT TAB */}
      {tab === 'audit' && (
        <div>
          <div style={{
            padding: '10px 14px', borderRadius: '8px', backgroundColor: 'var(--primary-light)',
            border: '1px solid var(--border)', color: 'var(--primary-text)', fontSize: '0.82rem',
            marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px'
          }}>
            <Lock size={15} />
            <span>La bitácora de auditoría es de <strong>solo inserción</strong>: ningún perfil puede editar ni eliminar registros históricos.</span>
          </div>

          {/* Audit Filters */}
          <form
            onSubmit={e => { e.preventDefault(); setAuditOffset(0); loadAudit(0); }}
            style={{ ...cardStyle, padding: '14px', marginBottom: '16px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '8px', alignItems: 'end' }}
          >
            <div>
              <label htmlFor="audit-search" style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px' }}>Buscar</label>
              <input
                id="audit-search"
                type="text"
                value={auditSearch}
                onChange={e => setAuditSearch(e.target.value)}
                placeholder="Usuario, archivo o detalle..."
                style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.82rem' }}
              />
            </div>

            <div>
              <label htmlFor="audit-action" style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px' }}>Acción</label>
              <select
                id="audit-action"
                value={auditActionFilter}
                onChange={e => { setAuditActionFilter(e.target.value); setAuditOffset(0); }}
                style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.82rem' }}
              >
                <option value="">Todas las acciones</option>
                {auditActions.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>

            <div>
              <label htmlFor="audit-user" style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px' }}>Usuario</label>
              <select
                id="audit-user"
                value={auditUserFilter}
                onChange={e => { setAuditUserFilter(e.target.value); setAuditOffset(0); }}
                style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.82rem' }}
              >
                <option value="">Todos</option>
                {allUsers.map(u => <option key={u.id} value={u.id}>{u.full_name}</option>)}
              </select>
            </div>

            <div>
              <label htmlFor="audit-from" style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px' }}>Desde</label>
              <input
                id="audit-from"
                type="date"
                value={auditDateFrom}
                onChange={e => setAuditDateFrom(e.target.value)}
                style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.82rem' }}
              />
            </div>

            <div>
              <label htmlFor="audit-to" style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px' }}>Hasta</label>
              <input
                id="audit-to"
                type="date"
                value={auditDateTo}
                onChange={e => setAuditDateTo(e.target.value)}
                style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-strong)', fontSize: '0.82rem' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="submit"
                style={{ flex: 1, padding: '8px 12px', borderRadius: '6px', border: 'none', backgroundColor: 'var(--primary)', color: '#fff', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer' }}
              >
                Consultar
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuditSearch('');
                  setAuditActionFilter('');
                  setAuditUserFilter('');
                  setAuditDateFrom('');
                  setAuditDateTo('');
                  setAuditOffset(0);
                  loadAudit(0);
                }}
                style={{ padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface-alt)', color: 'var(--text-main)', fontSize: '0.82rem', cursor: 'pointer' }}
              >
                Limpiar
              </button>
            </div>
          </form>

          {/* Error State */}
          {auditError && (
            <div role="alert" style={{ padding: '14px 16px', backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', border: '1px solid var(--danger-border)', borderRadius: '8px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertCircle size={18} />
                <span>{auditError}</span>
              </div>
              <button
                type="button"
                onClick={() => loadAudit()}
                style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid var(--danger-border)', backgroundColor: 'var(--bg-surface)', color: 'var(--danger-text)', fontWeight: 600, cursor: 'pointer' }}
              >
                Reintentar
              </button>
            </div>
          )}

          {/* Loading State */}
          {auditLoading ? (
            <div style={{ ...cardStyle, padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
              <RefreshCw size={26} className="animate-spin" style={{ margin: '0 auto 10px', color: 'var(--primary)' }} />
              <p role="status">Cargando registros de auditoría...</p>
            </div>
          ) : !auditError && auditLogs.length === 0 ? (
            /* Empty State */
            <div style={{ ...cardStyle, padding: '44px', textAlign: 'center', color: 'var(--text-muted)' }}>
              <History size={34} style={{ margin: '0 auto 10px', opacity: 0.5 }} />
              <p style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Bitácora sin registros</p>
              <p style={{ fontSize: '0.82rem', marginTop: '4px' }}>No existen eventos que coincidan con los filtros actuales.</p>
            </div>
          ) : !auditError && (
            /* Records Table */
            <div style={{ ...cardStyle, overflow: 'hidden' }}>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.8rem' }}>
                  <thead style={{ backgroundColor: 'var(--bg-surface-alt)', borderBottom: '1px solid var(--border)' }}>
                    <tr>
                      <th style={{ padding: '10px 14px', color: 'var(--text-secondary)' }}>Fecha y hora</th>
                      <th style={{ padding: '10px 14px', color: 'var(--text-secondary)' }}>Usuario</th>
                      <th style={{ padding: '10px 14px', color: 'var(--text-secondary)' }}>Tipo de acción</th>
                      <th style={{ padding: '10px 14px', color: 'var(--text-secondary)' }}>Recurso / Archivo afectado</th>
                      <th style={{ padding: '10px 14px', color: 'var(--text-secondary)' }}>Detalle</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map(log => {
                      const { summary, resourceName } = formatAuditDetail(log.detail);
                      const isSecurityAlert = log.action.includes('DENIED') || log.action.includes('FAILED');
                      return (
                        <tr key={log.id} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td style={{ padding: '10px 14px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                            {new Date(log.created_at).toLocaleString('es-ES')}
                          </td>
                          <td style={{ padding: '10px 14px', fontWeight: 600, color: 'var(--text-main)' }}>
                            {log.user_name}
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <span style={{
                              padding: '2px 7px', borderRadius: '4px', fontSize: '0.72rem', fontWeight: 700,
                              backgroundColor: isSecurityAlert ? 'var(--danger-bg)' : 'var(--badge-bg)',
                              color: isSecurityAlert ? 'var(--danger-text)' : 'var(--badge-text)'
                            }}>
                              {log.action}
                            </span>
                          </td>
                          <td style={{ padding: '10px 14px', color: 'var(--text-secondary)' }}>
                            {formatObjectLabel(log, resourceName)}
                          </td>
                          <td style={{ padding: '10px 14px', color: 'var(--text-muted)', maxWidth: '340px', wordBreak: 'break-word' }}>
                            {summary}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination Controls */}
              <div style={{
                padding: '12px 16px', borderTop: '1px solid var(--border)', backgroundColor: 'var(--bg-surface-alt)',
                display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px', fontSize: '0.8rem'
              }}>
                <span style={{ color: 'var(--text-muted)' }}>
                  Mostrando {auditOffset + 1}–{Math.min(auditOffset + auditLogs.length, auditTotal)} de {auditTotal} eventos
                </span>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <select
                    aria-label="Registros por página"
                    value={auditLimit}
                    onChange={e => { setAuditLimit(Number(e.target.value)); setAuditOffset(0); }}
                    style={{ padding: '4px 8px', borderRadius: '5px', border: '1px solid var(--border-strong)', fontSize: '0.78rem' }}
                  >
                    <option value={10}>10 / pág</option>
                    <option value={25}>25 / pág</option>
                    <option value={50}>50 / pág</option>
                  </select>
                  <button
                    type="button"
                    disabled={auditOffset === 0}
                    onClick={() => setAuditOffset(Math.max(0, auditOffset - auditLimit))}
                    style={{
                      padding: '5px 10px', borderRadius: '5px', border: '1px solid var(--border-strong)',
                      backgroundColor: 'var(--bg-surface)', color: 'var(--text-main)',
                      cursor: auditOffset === 0 ? 'not-allowed' : 'pointer', opacity: auditOffset === 0 ? 0.5 : 1
                    }}
                  >
                    Anterior
                  </button>
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                    Página {currentPage} de {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={auditOffset + auditLimit >= auditTotal}
                    onClick={() => setAuditOffset(auditOffset + auditLimit)}
                    style={{
                      padding: '5px 10px', borderRadius: '5px', border: '1px solid var(--border-strong)',
                      backgroundColor: 'var(--bg-surface)', color: 'var(--text-main)',
                      cursor: auditOffset + auditLimit >= auditTotal ? 'not-allowed' : 'pointer',
                      opacity: auditOffset + auditLimit >= auditTotal ? 0.5 : 1
                    }}
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. BACKUPS TAB */}
      {tab === 'backups' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Respaldos sincronizados de la base de datos PostgreSQL y los archivos binarios verificados por SHA-256.
            </p>
            <button
              type="button"
              onClick={handleCreateBackup}
              style={{ padding: '8px 16px', backgroundColor: 'var(--primary)', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }}
            >
              + Generar respaldo manual ahora
            </button>
          </div>

          {backupsError && (
            <div role="alert" style={{ padding: '12px 16px', backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', border: '1px solid var(--danger-border)', borderRadius: '8px', marginBottom: '14px' }}>
              {backupsError}
            </div>
          )}

          {backupsLoading ? (
            <div style={{ ...cardStyle, padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>Cargando respaldos...</div>
          ) : backups.length === 0 ? (
            <div style={{ ...cardStyle, padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>Todavía no se han registrado respaldos.</div>
          ) : (
            <div style={{ ...cardStyle, overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
                <thead style={{ backgroundColor: 'var(--bg-surface-alt)', borderBottom: '1px solid var(--border)' }}>
                  <tr>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>Nombre de archivo</th>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>Fecha</th>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>Tamaño</th>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>Estado</th>
                    <th style={{ padding: '12px 16px', color: 'var(--text-secondary)', textAlign: 'right' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.map(b => (
                    <tr key={b.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text-main)' }}>{b.filename}</td>
                      <td style={{ padding: '12px 16px', color: 'var(--text-muted)' }}>{new Date(b.created_at).toLocaleString('es-ES')}</td>
                      <td style={{ padding: '12px 16px', color: 'var(--text-muted)' }}>{(b.size_bytes / 1024).toFixed(1)} KB</td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ color: b.status === 'success' ? 'var(--success-text)' : 'var(--danger-text)', fontWeight: 600 }}>
                          {b.status === 'success' ? 'Completado' : 'Fallido'}
                        </span>
                        {b.restore_status && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            Última restauración: {b.restore_status === 'success' ? 'Exitosa' : 'Fallida'}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {b.status === 'success' && (
                          <>
                            <button
                              type="button"
                              onClick={() => api.backups.download(b.id, b.filename).catch(err => showToast(err.message, 'error'))}
                              style={{ color: 'var(--primary-text)', fontWeight: 600, marginRight: '12px', background: 'none', border: 'none', cursor: 'pointer' }}
                            >
                              Descargar ZIP
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRestoreBackup(b.id)}
                              style={{ padding: '5px 10px', backgroundColor: '#d97706', color: '#fff', border: 'none', borderRadius: '4px', fontWeight: 600, cursor: 'pointer' }}
                            >
                              Restaurar sistema
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 6. SYSTEM CONFIG TAB */}
      {tab === 'config' && (
        <div style={{ ...cardStyle, padding: '20px' }}>
          <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '12px', color: 'var(--text-main)' }}>
            Configuración operativa vigente del sistema
          </h3>
          {systemLoading && <p role="status" style={{ color: 'var(--text-muted)' }}>Cargando parámetros...</p>}
          {systemError && <p role="alert" style={{ color: 'var(--danger-text)' }}>{systemError}</p>}
          {systemInfo && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
              {[
                { label: 'Límite máximo por archivo', value: `${systemInfo.configuration.maxFileSizeMb} MB` },
                { label: 'Expiración de bloqueos de edición', value: `${systemInfo.configuration.lockTimeoutMinutes} minutos` },
                { label: 'Retención en papelera', value: `${systemInfo.configuration.trashRetentionDays} días` },
                { label: 'Duración máxima de sesión', value: systemInfo.configuration.sessionDuration },
                { label: 'Motor de base de datos', value: systemInfo.configuration.databaseEngine },
                { label: 'Almacenamiento de binarios', value: systemInfo.configuration.storageMode },
                { label: 'Notificaciones por correo (SMTP)', value: systemInfo.configuration.smtpConfigured ? 'Configurado' : 'No configurado' },
                { label: 'Entorno de ejecución', value: systemInfo.configuration.environment }
              ].map((item, idx) => (
                <div key={idx} style={{ padding: '12px', borderRadius: '8px', backgroundColor: 'var(--bg-surface-alt)', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '4px' }}>{item.label}</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)' }}>{item.value}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CreateUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('editor');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.users.create({
        full_name: fullName.trim(),
        username: username.trim(),
        email: email.trim(),
        password,
        role
      });
      onCreated();
    } catch (err: any) {
      setError(err.message || 'No se pudo crear la cuenta.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="create-user-title" style={{
      position: 'fixed', inset: 0, backgroundColor: 'var(--bg-overlay)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: '16px'
    }}>
      <div style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '12px', width: '100%', maxWidth: '460px', padding: '24px', boxShadow: 'var(--shadow-lg)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h3 id="create-user-title" style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-main)' }}>Crear nuevo usuario</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={20} /></button>
        </div>

        {error && (
          <div role="alert" style={{ padding: '8px 12px', backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', borderRadius: '6px', fontSize: '0.82rem', marginBottom: '12px' }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '12px' }}>
          <div>
            <label htmlFor="new-user-fullname" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>Nombre completo *</label>
            <input id="new-user-fullname" type="text" required value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Ej. Ana Martínez" style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)' }} />
          </div>
          <div>
            <label htmlFor="new-user-username" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>Nombre de usuario *</label>
            <input id="new-user-username" type="text" required value={username} onChange={e => setUsername(e.target.value)} placeholder="Ej. amartinez" style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)' }} />
          </div>
          <div>
            <label htmlFor="new-user-email" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>Correo electrónico *</label>
            <input id="new-user-email" type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="amartinez@empresa.com" style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)' }} />
          </div>
          <div>
            <label htmlFor="new-user-password" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>Contraseña inicial (mínimo 8 caracteres) *</label>
            <input id="new-user-password" type="password" required minLength={8} value={password} onChange={e => setPassword(e.target.value)} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)' }} />
          </div>
          <div>
            <label htmlFor="new-user-role" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>Rol asignado *</label>
            <select id="new-user-role" value={role} onChange={e => setRole(e.target.value as UserRole)} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)' }}>
              <option value="admin">Administrador</option>
              <option value="editor">Editor</option>
              <option value="reviewer">Revisor</option>
              <option value="reader">Lector</option>
            </select>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
            <button type="button" onClick={onClose} style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-main)', cursor: 'pointer' }}>Cancelar</button>
            <button type="submit" disabled={submitting} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', backgroundColor: 'var(--primary)', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
              {submitting ? 'Guardando...' : 'Crear usuario'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function EditUserModal({ user, isSelf, onClose, onUpdated }: { user: User; isSelf: boolean; onClose: () => void; onUpdated: () => void }) {
  const [fullName, setFullName] = useState(user.full_name || user.fullName || '');
  const [email, setEmail] = useState(user.email || '');
  const [role, setRole] = useState<UserRole>(user.role);
  const [isActive, setIsActive] = useState(Number(user.is_active) === 1);
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.users.update(user.id, {
        full_name: fullName.trim(),
        email: email.trim(),
        role,
        is_active: isActive,
        ...(newPassword.trim() ? { password: newPassword } : {})
      });
      onUpdated();
    } catch (err: any) {
      setError(err.message || 'No se pudo actualizar la cuenta.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="edit-user-title" style={{
      position: 'fixed', inset: 0, backgroundColor: 'var(--bg-overlay)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: '16px'
    }}>
      <div style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '12px', width: '100%', maxWidth: '460px', padding: '24px', boxShadow: 'var(--shadow-lg)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <h3 id="edit-user-title" style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-main)' }}>Editar usuario (@{user.username})</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={20} /></button>
        </div>

        {error && (
          <div role="alert" style={{ padding: '8px 12px', backgroundColor: 'var(--danger-bg)', color: 'var(--danger-text)', borderRadius: '6px', fontSize: '0.82rem', marginBottom: '12px' }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '12px' }}>
          <div>
            <label htmlFor="edit-user-fullname" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>Nombre completo *</label>
            <input id="edit-user-fullname" type="text" required value={fullName} onChange={e => setFullName(e.target.value)} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)' }} />
          </div>
          <div>
            <label htmlFor="edit-user-email" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>Correo electrónico *</label>
            <input id="edit-user-email" type="email" required value={email} onChange={e => setEmail(e.target.value)} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)' }} />
          </div>
          <div>
            <label htmlFor="edit-user-role" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>Rol *</label>
            <select id="edit-user-role" value={role} onChange={e => setRole(e.target.value as UserRole)} style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)' }}>
              <option value="admin">Administrador</option>
              <option value="editor">Editor</option>
              <option value="reviewer">Revisor</option>
              <option value="reader">Lector</option>
            </select>
          </div>
          <div>
            <label htmlFor="edit-user-password" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>Nueva contraseña (dejar vacío para conservar la actual)</label>
            <input id="edit-user-password" type="password" minLength={8} value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="Mínimo 8 caracteres si desea cambiarla" style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border-strong)' }} />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', color: 'var(--text-secondary)', cursor: isSelf ? 'not-allowed' : 'pointer' }}>
            <input type="checkbox" checked={isActive} disabled={isSelf} onChange={e => setIsActive(e.target.checked)} />
            Cuenta activa {isSelf && '(no puede desactivar su propia cuenta)'}
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
            <button type="button" onClick={onClose} style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-main)', cursor: 'pointer' }}>Cancelar</button>
            <button type="submit" disabled={submitting} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', backgroundColor: 'var(--primary)', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
              {submitting ? 'Guardando...' : 'Guardar cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
