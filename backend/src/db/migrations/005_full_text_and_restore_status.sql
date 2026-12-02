ALTER TABLE file_versions
  ADD COLUMN extracted_text TEXT NOT NULL DEFAULT '';

UPDATE file_versions v
SET extracted_text = i.extracted_text
FROM file_content_index i
WHERE i.version_id = v.id
  AND i.file_id = v.file_id;

ALTER TABLE file_versions
  ADD COLUMN search_vector tsvector
  GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, COALESCE(extracted_text, ''))) STORED;

CREATE INDEX file_versions_search_vector_gin_idx
  ON file_versions USING GIN(search_vector);

ALTER TABLE backups
  ADD COLUMN restore_status TEXT CHECK (restore_status IN ('success', 'failed')),
  ADD COLUMN last_restored_at TIMESTAMPTZ,
  ADD COLUMN restore_error TEXT;
