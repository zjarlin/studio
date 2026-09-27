CREATE TABLE platform_cache_entry (
    namespace TEXT NOT NULL,
    cache_key TEXT NOT NULL,
    cache_value TEXT NOT NULL,
    expires_at INTEGER,
    PRIMARY KEY (namespace, cache_key)
);

CREATE INDEX idx_platform_cache_entry_expires_at
    ON platform_cache_entry(expires_at)
    WHERE expires_at IS NOT NULL;
