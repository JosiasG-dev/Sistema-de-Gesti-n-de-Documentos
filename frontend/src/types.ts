export type UserRole = 'admin' | 'editor' | 'reviewer' | 'reader';

export interface User {
  id: number;
  username: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive?: number;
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
  can_manage?: boolean;
  subfolders_count?: number;
  files_count?: number;
}

export interface FileItem {
  id: number;
  name: string;
  folder_id: number | null;
  is_locked: number;
  locked_by_name?: string | null;
  locked_at?: string | null;
  review_status: 'none' | 'pending' | 'reviewed' | 'changes_requested';
  version_number: number;
  size_bytes: number;
  comment?: string;
  version_date?: string;
  mime_type?: string;
  extension?: string;
  author_name?: string;
  tags?: Tag[];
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
  detail: string | null;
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
