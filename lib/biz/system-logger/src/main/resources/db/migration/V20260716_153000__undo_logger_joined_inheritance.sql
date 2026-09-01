DO $$
DECLARE
  table_name TEXT;
  sequence_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'infra_api_access_log',
    'infra_api_error_log',
    'system_login_log',
    'system_operate_log'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS tenant_id BIGINT', table_name);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS create_time TIMESTAMP', table_name);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS update_time TIMESTAMP', table_name);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS creator BIGINT', table_name);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS updater BIGINT', table_name);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS deleted INTEGER', table_name);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS trace_id VARCHAR(255)', table_name);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS user_id BIGINT', table_name);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS request_method VARCHAR(255)', table_name);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS request_url VARCHAR(255)', table_name);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS user_ip VARCHAR(255)', table_name);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS user_agent TEXT', table_name);

    EXECUTE format(
      'UPDATE %1$I target SET tenant_id = source.tenant_id, create_time = source.create_time, update_time = source.update_time, creator = source.creator, updater = source.updater, deleted = source.deleted, trace_id = source.trace_id, user_id = source.user_id, request_method = source.request_method, request_url = source.request_url, user_ip = source.user_ip, user_agent = source.user_agent FROM system_log_record source WHERE target.id = source.id',
      table_name
    );

    EXECUTE format('ALTER TABLE %I ALTER COLUMN create_time SET NOT NULL', table_name);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN deleted SET NOT NULL', table_name);

    sequence_name := table_name || '_id_seq';
    EXECUTE format('CREATE SEQUENCE IF NOT EXISTS %I', sequence_name);
    EXECUTE format(
      'SELECT setval(%L, COALESCE((SELECT MAX(id) FROM %I), 0) + 1, false)',
      sequence_name,
      table_name
    );
    EXECUTE format('ALTER TABLE %I ALTER COLUMN id SET DEFAULT nextval(%L)', table_name, sequence_name);
    EXECUTE format('ALTER SEQUENCE %I OWNED BY %I.id', sequence_name, table_name);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (user_id)', 'idx_' || table_name || '_user_id', table_name);
  END LOOP;
END $$;

ALTER TABLE "infra_api_access_log" DROP CONSTRAINT IF EXISTS "fk_infra_api_access_log_id";
ALTER TABLE "infra_api_error_log" DROP CONSTRAINT IF EXISTS "fk_infra_api_error_log_id";
ALTER TABLE "system_login_log" DROP CONSTRAINT IF EXISTS "fk_system_login_log_id";
ALTER TABLE "system_operate_log" DROP CONSTRAINT IF EXISTS "fk_system_operate_log_id";

DROP TABLE "system_log_record";
