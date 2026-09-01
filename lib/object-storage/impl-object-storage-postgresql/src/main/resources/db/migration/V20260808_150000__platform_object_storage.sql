CREATE TABLE IF NOT EXISTS platform_object_storage (
    object_key TEXT PRIMARY KEY,
    content BYTEA NOT NULL,
    content_length BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_platform_object_storage_content_length CHECK (content_length >= 0)
);

COMMENT ON TABLE platform_object_storage IS 'PostgreSQL object storage.';
COMMENT ON COLUMN platform_object_storage.object_key IS 'Caller-assigned stable object key.';
COMMENT ON COLUMN platform_object_storage.content IS 'Raw binary object content.';
COMMENT ON COLUMN platform_object_storage.content_length IS 'Object size in bytes.';
