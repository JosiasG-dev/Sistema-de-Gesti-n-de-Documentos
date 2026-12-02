ALTER TABLE users
  ADD COLUMN IF NOT EXISTS theme_preference TEXT NOT NULL DEFAULT 'light'
  CHECK (theme_preference IN ('light', 'dark'));

ALTER TABLE permissions
  ADD COLUMN IF NOT EXISTS can_download_history SMALLINT NOT NULL DEFAULT 1
  CHECK (can_download_history IN (0, 1));
