DELETE FROM permissions older
USING permissions newer
WHERE older.folder_id = newer.folder_id
  AND older.id > newer.id
  AND (
    (older.user_id IS NOT NULL AND older.user_id = newer.user_id)
    OR
    (older.user_id IS NULL AND newer.user_id IS NULL
      AND older.role IS NOT NULL AND older.role = newer.role)
  );

CREATE UNIQUE INDEX permissions_folder_user_uq
  ON permissions(folder_id, user_id)
  WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX permissions_folder_role_uq
  ON permissions(folder_id, role)
  WHERE user_id IS NULL AND role IS NOT NULL;

CREATE TABLE file_followers (
  file_id BIGINT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(file_id, user_id)
);
CREATE INDEX file_followers_user_idx ON file_followers(user_id, file_id);
