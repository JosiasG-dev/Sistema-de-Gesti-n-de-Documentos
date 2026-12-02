CREATE OR REPLACE FUNCTION prevent_file_version_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'file_versions are immutable; UPDATE is forbidden'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER file_versions_immutable
BEFORE UPDATE ON file_versions
FOR EACH ROW EXECUTE FUNCTION prevent_file_version_update();
