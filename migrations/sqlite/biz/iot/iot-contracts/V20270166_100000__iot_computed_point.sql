-- 计算点位（用已有测点算新测点）：定义与运行状态两张表（SQLite）。
-- 与 PostgreSQL 的 V20270160_100000__iot_computed_point.sql 逐列对齐；
-- 方言差异只有自增主键、布尔与时间列。

CREATE TABLE IF NOT EXISTS iot_computed_point (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    device_node_id INTEGER NOT NULL,
    point_key TEXT NOT NULL,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    expression TEXT NOT NULL,
    inputs TEXT NOT NULL,
    unit TEXT,
    precision INTEGER,
    window_seconds INTEGER,
    rate_window_seconds INTEGER,
    stale_millis INTEGER,
    history_precision REAL,
    enabled INTEGER NOT NULL DEFAULT 1,
    revision INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    updated_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    UNIQUE (device_node_id, point_key)
);
CREATE INDEX IF NOT EXISTS idx_iot_computed_point_device
    ON iot_computed_point (device_node_id, enabled);

CREATE TABLE IF NOT EXISTS iot_computed_state (
    point_id INTEGER PRIMARY KEY,
    accumulator REAL,
    last_source_millis INTEGER,
    window_start_millis INTEGER,
    window_baseline TEXT,
    window_emitted_millis INTEGER,
    updated_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
