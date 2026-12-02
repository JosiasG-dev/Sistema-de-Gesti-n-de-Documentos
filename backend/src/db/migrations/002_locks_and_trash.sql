ALTER TABLE files ADD COLUMN locked_expires_at TIMESTAMPTZ;
CREATE INDEX files_lock_expiry_idx ON files(locked_expires_at) WHERE is_locked = 1;
CREATE INDEX files_trash_expiry_idx ON files(deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX folders_trash_expiry_idx ON folders(deleted_at) WHERE deleted_at IS NOT NULL;
