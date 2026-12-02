export type UserRole = 'admin' | 'editor' | 'reviewer' | 'reader';
export type ThemeMode = 'light' | 'dark';

export interface User {
  id: number;
  username: string;
  email: string;
  fullName: string;
  full_name?: string;
  role: UserRole;
  isActive?: number;
  is_active?: number;
  themePreference?: ThemeMode;
  theme_preference?: ThemeMode;
  created_at?: string;
  last_login_at?: string | null;
  versions_count?: number;
  audit_count?: number;
}

export interface Tag {
  id: number;
  name: string;
  color: string;
}

export interface Folder {
  id: number;
  name: string;
  parent_id: number | null;
  owner_name?: string;
  owner_id?: number;
  can_write?: boolean;
  can_manage?: boolean;
  subfolders_count?: number;
  files_count?: number;
}

export interface FileCapabilities {
  can_view_history: boolean;
  can_download_current: boolean;
  can_download_history: boolean;
  can_upload_version: boolean;
  can_restore_version: boolean;
  can_rename: boolean;
  can_delete: boolean;
  can_lock: boolean;
  can_comment: boolean;
}

export interface FileItem {
  id: number;
  name: string;
  folder_id: number | null;
  folder_name?: string | null;
  is_locked: number;
  locked_by_name?: string | null;
  locked_at?: string | null;
  review_status: 'none' | 'pending' | 'reviewed' | 'changes_requested';
  assigned_review_status?: string;
  version_number: number;
  size_bytes: number;
  comment?: string;
  version_date?: string;
  mime_type?: string;
  extension?: string;
  author_name?: string;
  tags?: Tag[];
  can_write?: boolean;
  can_download_history?: boolean;
  capabilities?: FileCapabilities;
  commentsCount?: number;
  versionsCount?: number;
}

export interface FileVersion {
  id: number;
  version_number: number;
  comment: string;
  size_bytes: number;
  sha256_hash: string;
  mime_type: string;
  extension: string;
  created_at: string;
  author_id?: number;
  author_name: string;
  is_current: number;
}

export interface NotificationItem {
  id: number;
  recipient_id: number;
  type: string;
  title: string;
  message: string;
  file_id: number | null;
  is_read: number;
  created_at: string;
}

export interface AuditLog {
  id: number;
  user_id: number | null;
  user_name: string;
  action: string;
  object_type: string;
  object_id: string | null;
  detail: string | Record<string, any> | null;
  ip_address: string;
  created_at: string;
}

export interface BackupItem {
  id: number;
  filename: string;
  file_path?: string;
  size_bytes: number;
  status: 'success' | 'failed';
  error_message: string | null;
  restore_status?: 'success' | 'failed' | null;
  last_restored_at?: string | null;
  restore_error?: string | null;
  created_by_name: string | null;
  created_at: string;
}

export interface CommentItem {
  id: number;
  file_id: number;
  version_id: number | null;
  author_id: number;
  author_name: string;
  text: string;
  mentions: string;
  created_at: string;
  version_number?: number;
}
