CREATE TABLE users (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'reviewer', 'reader')),
  is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX users_username_ci_uq ON users (LOWER(username));
CREATE UNIQUE INDEX users_email_ci_uq ON users (LOWER(email));

CREATE TABLE folders (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id BIGINT REFERENCES folders(id) ON DELETE CASCADE,
  owner_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ,
  is_deleted SMALLINT NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX folders_parent_idx ON folders(parent_id);
CREATE INDEX folders_deleted_idx ON folders(deleted_at);
CREATE INDEX folders_name_ci_idx ON folders(LOWER(name));

CREATE TABLE files (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  folder_id BIGINT REFERENCES folders(id) ON DELETE SET NULL,
  current_version_id BIGINT,
  is_locked SMALLINT NOT NULL DEFAULT 0 CHECK (is_locked IN (0, 1)),
  locked_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  locked_by_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  locked_at TIMESTAMPTZ,
  review_status TEXT NOT NULL DEFAULT 'none' CHECK (review_status IN ('none', 'pending', 'reviewed', 'changes_requested')),
  is_deleted SMALLINT NOT NULL DEFAULT 0 CHECK (is_deleted IN (0, 1)),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX files_folder_idx ON files(folder_id, is_deleted);
CREATE INDEX files_name_ci_idx ON files(LOWER(name));
CREATE INDEX files_deleted_at_idx ON files(deleted_at);
CREATE INDEX files_created_at_idx ON files(created_at);
CREATE INDEX files_updated_at_idx ON files(updated_at);
CREATE INDEX files_locked_by_idx ON files(locked_by);

CREATE TABLE file_versions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  file_id BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  author_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  comment TEXT NOT NULL CHECK (LENGTH(BTRIM(comment)) > 0),
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  sha256_hash CHAR(64) NOT NULL,
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  extension TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(file_id, version_number)
);
CREATE INDEX file_versions_file_idx ON file_versions(file_id, version_number DESC);
CREATE INDEX file_versions_author_idx ON file_versions(author_id);
CREATE INDEX file_versions_hash_idx ON file_versions(sha256_hash);
CREATE INDEX file_versions_created_at_idx ON file_versions(created_at);
ALTER TABLE files ADD CONSTRAINT files_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES file_versions(id) ON DELETE SET NULL;

CREATE VIEW versions AS SELECT * FROM file_versions;

CREATE TABLE permissions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  folder_id BIGINT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  role TEXT CHECK (role IN ('admin', 'editor', 'reviewer', 'reader')),
  access_level TEXT NOT NULL CHECK (access_level IN ('read', 'write', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (user_id IS NOT NULL OR role IS NOT NULL)
);
CREATE INDEX permissions_folder_idx ON permissions(folder_id);
CREATE INDEX permissions_user_idx ON permissions(user_id);
CREATE INDEX permissions_role_idx ON permissions(role);

CREATE TABLE comments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  file_id BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  version_id BIGINT REFERENCES file_versions(id) ON DELETE SET NULL,
  author_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  mentions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX comments_file_idx ON comments(file_id);
CREATE INDEX comments_version_idx ON comments(version_id);

CREATE TABLE tags (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#3b82f6',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX tags_name_ci_uq ON tags(LOWER(name));
CREATE TABLE file_tags (
  file_id BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  tag_id BIGINT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY(file_id, tag_id)
);
CREATE INDEX file_tags_tag_idx ON file_tags(tag_id);

CREATE TABLE reviews (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  file_id BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  version_id BIGINT NOT NULL REFERENCES file_versions(id) ON DELETE CASCADE,
  requested_by_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewer_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'changes_requested')),
  observations TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);
CREATE INDEX reviews_reviewer_idx ON reviews(reviewer_id, status);
CREATE TABLE notifications (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recipient_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  file_id BIGINT REFERENCES files(id) ON DELETE SET NULL,
  is_read SMALLINT NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX notifications_user_idx ON notifications(recipient_id, is_read);
CREATE INDEX notifications_created_idx ON notifications(created_at);

CREATE TABLE audit_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL,
  action TEXT NOT NULL,
  object_type TEXT NOT NULL,
  object_id TEXT,
  detail JSONB,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX audit_action_date_idx ON audit_logs(action, created_at);
CREATE INDEX audit_user_date_idx ON audit_logs(user_id, created_at);

CREATE TABLE revoked_tokens (
  jti UUID PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX revoked_tokens_expiry_idx ON revoked_tokens(expires_at);

CREATE TABLE share_links (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  file_id BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  version_id BIGINT REFERENCES file_versions(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  access_count BIGINT NOT NULL DEFAULT 0,
  created_by_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX share_links_expiry_idx ON share_links(expires_at);
CREATE VIEW shared_links AS SELECT * FROM share_links;

CREATE TABLE backups (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  filename TEXT NOT NULL,
  file_path TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('success', 'failed')),
  error_message TEXT,
  created_by_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX backups_created_at_idx ON backups(created_at);

CREATE TABLE file_content_index (
  file_id BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  version_id BIGINT NOT NULL REFERENCES file_versions(id) ON DELETE CASCADE,
  extracted_text TEXT NOT NULL,
  PRIMARY KEY(file_id, version_id)
);
