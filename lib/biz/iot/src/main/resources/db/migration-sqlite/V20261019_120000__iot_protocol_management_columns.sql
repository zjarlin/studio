-- 与 PG 迁移同义（SQLite 不支持 ADD COLUMN IF NOT EXISTS，由 Flyway 版本保证只执行一次）。
ALTER TABLE iot_protocol ADD COLUMN builtin BOOLEAN NOT NULL DEFAULT 0;
ALTER TABLE iot_protocol ADD COLUMN protocol_category TEXT;
ALTER TABLE iot_protocol ADD COLUMN bounded_context TEXT;
ALTER TABLE iot_protocol ADD COLUMN communication_model TEXT;
ALTER TABLE iot_protocol ADD COLUMN point_term TEXT;
ALTER TABLE iot_protocol ADD COLUMN address_term TEXT;
ALTER TABLE iot_protocol ADD COLUMN description TEXT;

CREATE TABLE IF NOT EXISTS iot_protocol_field (
    id BIGINT NOT NULL PRIMARY KEY,
    create_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    update_time TIMESTAMP,
    updater BIGINT,
    creator BIGINT,
    deleted INTEGER DEFAULT 0,
    protocol_id BIGINT NOT NULL,
    field_group TEXT NOT NULL,
    field_key TEXT NOT NULL,
    label TEXT NOT NULL,
    term TEXT,
    data_type TEXT,
    required BOOLEAN NOT NULL DEFAULT 0,
    default_value TEXT,
    value_range TEXT,
    how_to_fill TEXT,
    pitfall TEXT,
    sort_no INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_iot_protocol_field_protocol_id ON iot_protocol_field (protocol_id);
