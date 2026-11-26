CREATE TABLE IF NOT EXISTS infra_file_content (
    id BIGINT PRIMARY KEY,
    config_id BIGINT NOT NULL,
    path TEXT NOT NULL,
    content BYTEA NOT NULL,
    creator TEXT,
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updater TEXT,
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted SMALLINT NOT NULL DEFAULT 0
);

COMMENT ON TABLE infra_file_content IS 'PostgreSQL 文件二进制内容。';
COMMENT ON COLUMN infra_file_content.id IS '与 infra_file.id 相同的文件主键。';
COMMENT ON COLUMN infra_file_content.content IS '文件原始二进制内容。';
