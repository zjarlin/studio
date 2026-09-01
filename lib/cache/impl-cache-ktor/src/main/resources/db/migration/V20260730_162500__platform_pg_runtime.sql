CREATE TABLE IF NOT EXISTS platform_cache_entry (
    namespace TEXT NOT NULL,
    cache_key TEXT NOT NULL,
    cache_value TEXT NOT NULL,
    expires_at TIMESTAMPTZ,
    PRIMARY KEY (namespace, cache_key)
);

CREATE INDEX IF NOT EXISTS idx_platform_cache_entry_expires_at
    ON platform_cache_entry(expires_at)
    WHERE expires_at IS NOT NULL;

COMMENT ON TABLE platform_cache_entry IS 'PostgreSQL 统一短期缓存。';
COMMENT ON COLUMN platform_cache_entry.namespace IS '缓存命名空间。';
COMMENT ON COLUMN platform_cache_entry.cache_key IS '缓存键。';
COMMENT ON COLUMN platform_cache_entry.cache_value IS '字符串缓存值。';
COMMENT ON COLUMN platform_cache_entry.expires_at IS '过期时间，空值表示不过期。';
