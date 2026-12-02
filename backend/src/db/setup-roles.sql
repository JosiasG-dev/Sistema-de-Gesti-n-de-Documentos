\set ON_ERROR_STOP on
\getenv runtime_user DB_USER
\getenv runtime_password DB_PASSWORD
\getenv migration_user DB_MIGRATION_USER
\getenv migration_password DB_MIGRATION_PASSWORD
\getenv legacy_owner DB_LEGACY_OWNER

SELECT (
  :'runtime_user' <> :'migration_user'
  AND :'runtime_user' <> current_user
  AND :'migration_user' <> current_user
  AND :'runtime_password' <> ''
  AND :'migration_password' <> ''
) AS role_names_valid \gset

\if :role_names_valid
\else
\echo 'Runtime, migration, and bootstrap users must be distinct and passwords must be set.'
\quit 3
\endif

SELECT format(
  'CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'runtime_user', :'runtime_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'runtime_user')
\gexec

SELECT format(
  'ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'runtime_user', :'runtime_password'
) \gexec

SELECT format(
  'CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'migration_user', :'migration_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'migration_user')
\gexec

SELECT format(
  'ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'migration_user', :'migration_password'
) \gexec

SELECT format('REVOKE %I FROM %I', granted.rolname, member.rolname)
FROM pg_auth_members membership
JOIN pg_roles granted ON granted.oid = membership.roleid
JOIN pg_roles member ON member.oid = membership.member
WHERE member.rolname IN (:'runtime_user', :'migration_user')
\gexec

SELECT format(
  'ALTER %s %I.%I OWNER TO %I',
  CASE rel.relkind
    WHEN 'v' THEN 'VIEW'
    WHEN 'm' THEN 'MATERIALIZED VIEW'
    WHEN 'S' THEN 'SEQUENCE'
    WHEN 'f' THEN 'FOREIGN TABLE'
    ELSE 'TABLE'
  END,
  namespace.nspname,
  rel.relname,
  :'migration_user'
)
FROM pg_class rel
JOIN pg_namespace namespace ON namespace.oid = rel.relnamespace
WHERE namespace.nspname = 'public'
  AND rel.relowner = (SELECT oid FROM pg_roles WHERE rolname = :'legacy_owner')
  AND rel.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
  AND (
    rel.relkind <> 'S'
    OR NOT EXISTS (
      SELECT 1
      FROM pg_depend dependency
      WHERE dependency.classid = 'pg_class'::regclass
        AND dependency.objid = rel.oid
        AND dependency.refclassid = 'pg_class'::regclass
        AND dependency.deptype IN ('a', 'i')
    )
  )
  AND :'legacy_owner' <> ''
  AND :'legacy_owner' <> :'migration_user'
\gexec

SELECT format(
  'ALTER %s %I.%I(%s) OWNER TO %I',
  CASE routine.prokind WHEN 'p' THEN 'PROCEDURE' ELSE 'FUNCTION' END,
  namespace.nspname,
  routine.proname,
  pg_get_function_identity_arguments(routine.oid),
  :'migration_user'
)
FROM pg_proc routine
JOIN pg_namespace namespace ON namespace.oid = routine.pronamespace
WHERE namespace.nspname = 'public'
  AND routine.proowner = (SELECT oid FROM pg_roles WHERE rolname = :'legacy_owner')
  AND routine.prokind IN ('f', 'p')
  AND :'legacy_owner' <> ''
  AND :'legacy_owner' <> :'migration_user'
\gexec

SELECT format(
  'ALTER %s %I.%I OWNER TO %I',
  CASE custom_type.typtype WHEN 'd' THEN 'DOMAIN' ELSE 'TYPE' END,
  namespace.nspname,
  custom_type.typname,
  :'migration_user'
)
FROM pg_type custom_type
JOIN pg_namespace namespace ON namespace.oid = custom_type.typnamespace
WHERE namespace.nspname = 'public'
  AND custom_type.typowner = (SELECT oid FROM pg_roles WHERE rolname = :'legacy_owner')
  AND custom_type.typrelid = 0
  AND custom_type.typtype IN ('e', 'd', 'r')
  AND :'legacy_owner' <> ''
  AND :'legacy_owner' <> :'migration_user'
\gexec

SELECT format('ALTER DATABASE %I OWNER TO %I', db_entry.datname, :'migration_user')
FROM pg_database db_entry
WHERE db_entry.datname = current_database()
   OR (right(db_entry.datname, 5) = '_test'
       AND db_entry.datdba = (SELECT oid FROM pg_roles WHERE rolname = :'legacy_owner'))
\gexec
ALTER SCHEMA public OWNER TO :"migration_user";
SELECT format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', db_entry.datname)
FROM pg_database db_entry
WHERE db_entry.datname = current_database()
   OR right(db_entry.datname, 5) = '_test'
\gexec
SELECT format(
  'GRANT CONNECT ON DATABASE %I TO %I, %I',
  db_entry.datname, :'runtime_user', :'migration_user'
)
FROM pg_database db_entry
WHERE db_entry.datname = current_database()
   OR right(db_entry.datname, 5) = '_test'
\gexec
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"runtime_user";
GRANT USAGE, CREATE ON SCHEMA public TO :"migration_user";

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"runtime_user";
SELECT format(
  'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I.%I TO %I',
  table_name.table_schema, table_name.table_name, :'runtime_user'
)
FROM information_schema.tables table_name
WHERE table_name.table_schema = 'public'
  AND table_name.table_name NOT IN ('audit_logs', 'schema_migrations')
\gexec
SELECT format(
  'REVOKE ALL ON TABLE public.audit_logs FROM PUBLIC, %I',
  :'runtime_user'
)
WHERE to_regclass('public.audit_logs') IS NOT NULL
\gexec
SELECT format(
  'GRANT SELECT, INSERT ON TABLE public.audit_logs TO %I',
  :'runtime_user'
)
WHERE to_regclass('public.audit_logs') IS NOT NULL
\gexec
SELECT format(
  'REVOKE ALL ON TABLE public.schema_migrations FROM PUBLIC, %I',
  :'runtime_user'
)
WHERE to_regclass('public.schema_migrations') IS NOT NULL
\gexec
SELECT format(
  'GRANT SELECT ON TABLE public.schema_migrations TO %I',
  :'runtime_user'
)
WHERE to_regclass('public.schema_migrations') IS NOT NULL
\gexec
SELECT format('REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, %I', :'runtime_user') \gexec

SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC',
  :'migration_user'
) \gexec
SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I',
  :'migration_user', :'runtime_user'
) \gexec
SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I',
  :'migration_user', :'runtime_user'
) \gexec
SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC',
  :'migration_user'
) \gexec
