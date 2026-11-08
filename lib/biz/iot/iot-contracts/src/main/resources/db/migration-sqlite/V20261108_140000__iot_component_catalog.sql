CREATE TABLE IF NOT EXISTS iot_component_catalog (
    id INTEGER PRIMARY KEY REFERENCES iot_node(id),
    component_key TEXT NOT NULL,
    title TEXT NOT NULL,
    protocol_configuration TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    updated_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_component_catalog_key ON iot_component_catalog(component_key);
ALTER TABLE iot_component_instance ADD COLUMN catalog_id INTEGER;
ALTER TABLE iot_component_instance ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
