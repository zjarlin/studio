-- 桌面新库的聚合结构。历史 PostgreSQL 数据不在此迁移中转换。
CREATE TABLE iot_node (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    source_type TEXT,
    source_id INTEGER,
    tenant_id INTEGER,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    UNIQUE(source_type,source_id),
    CHECK ((source_type IS NULL) = (source_id IS NULL))
);
INSERT INTO sqlite_sequence(name,seq) VALUES('iot_node',999999999999999);

CREATE TABLE base_node_relation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    create_time TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    update_time TIMESTAMP,
    graph_id INTEGER,
    graph_version INTEGER NOT NULL DEFAULT 1,
    from_node_id INTEGER NOT NULL REFERENCES iot_node(id),
    to_node_id INTEGER NOT NULL REFERENCES iot_node(id),
    relation TEXT NOT NULL,
    slot TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0,
    UNIQUE(from_node_id,to_node_id,relation,slot),
    CHECK(from_node_id <> to_node_id)
);
CREATE INDEX idx_iot_relation_target ON base_node_relation(to_node_id,relation);
CREATE UNIQUE INDEX uk_iot_single_target ON base_node_relation(from_node_id,relation)
    WHERE relation IN ('PRODUCT','MODEL','CONNECTION','INTERACTION');
CREATE UNIQUE INDEX uk_iot_component_slot ON base_node_relation(from_node_id,slot) WHERE relation='COMPONENT';
CREATE UNIQUE INDEX uk_iot_owned_instance ON base_node_relation(to_node_id,relation) WHERE relation IN ('COMPONENT','PROPERTY','ACTION','EVENT');
CREATE UNIQUE INDEX uk_iot_interaction_slot ON base_node_relation(from_node_id,relation,slot) WHERE relation IN ('PROPERTY','ACTION','EVENT');
CREATE UNIQUE INDEX uk_iot_interaction_binding ON base_node_relation(to_node_id) WHERE relation='INTERACTION';

CREATE TABLE iot_model_document (
    id INTEGER PRIMARY KEY REFERENCES iot_node(id),
    model_key TEXT NOT NULL,
    version INTEGER NOT NULL CHECK(version > 0),
    title TEXT NOT NULL,
    document TEXT NOT NULL CHECK(json_valid(document) AND json_type(document)='object'),
    digest TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX idx_iot_model_key_version ON iot_model_document(model_key,version DESC);
CREATE TRIGGER trg_iot_model_no_update BEFORE UPDATE ON iot_model_document
BEGIN SELECT RAISE(ABORT,'Published model documents are immutable'); END;
CREATE TRIGGER trg_iot_model_no_delete BEFORE DELETE ON iot_model_document
BEGIN SELECT RAISE(ABORT,'Published model documents are immutable'); END;

CREATE TABLE iot_component_instance (
    id INTEGER PRIMARY KEY REFERENCES iot_node(id),
    component_key TEXT NOT NULL, instance_key TEXT NOT NULL, title TEXT NOT NULL
);
CREATE TABLE iot_connection (
    id INTEGER PRIMARY KEY REFERENCES iot_node(id),
    name TEXT NOT NULL, driver_id TEXT NOT NULL, protocol_code TEXT NOT NULL,
    connection_string TEXT NOT NULL,
    timeout_millis INTEGER NOT NULL DEFAULT 5000 CHECK(timeout_millis BETWEEN 500 AND 60000),
    interval_millis INTEGER NOT NULL DEFAULT 5000 CHECK(interval_millis BETWEEN 1000 AND 86400000),
    enabled INTEGER NOT NULL DEFAULT 0,
    settings TEXT NOT NULL DEFAULT '{}',
    updated_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE TABLE iot_interaction_instance (
    id INTEGER PRIMARY KEY REFERENCES iot_node(id), identifier TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('PROPERTY','ACTION','EVENT'))
);
CREATE TABLE iot_interaction_binding (
    id INTEGER PRIMARY KEY REFERENCES iot_node(id),
    read_address TEXT, write_address TEXT,
    scale REAL NOT NULL DEFAULT 1, offset_value REAL NOT NULL DEFAULT 0, quadratic REAL NOT NULL DEFAULT 0,
    configuration TEXT NOT NULL DEFAULT '{}',
    updated_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE TABLE iot_assembly_state (
    owner_id INTEGER PRIMARY KEY REFERENCES iot_node(id), revision INTEGER NOT NULL DEFAULT 1,
    enabled INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE TABLE iot_operation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_node_id INTEGER NOT NULL REFERENCES iot_node(id), tenant_id INTEGER,
    request_key TEXT NOT NULL, request_digest TEXT NOT NULL,
    configuration_revision TEXT NOT NULL, kind TEXT NOT NULL, interaction_key TEXT NOT NULL,
    state TEXT NOT NULL, input TEXT, result TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000), completed_at TIMESTAMP,
    UNIQUE(device_node_id,request_key)
);
CREATE TABLE iot_observed_event (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_node_id INTEGER NOT NULL REFERENCES iot_node(id), tenant_id INTEGER,
    configuration_revision TEXT NOT NULL, interaction_key TEXT NOT NULL, source TEXT NOT NULL,
    source_time TIMESTAMP, received_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000), data TEXT
);
CREATE INDEX idx_iot_observed_event_cursor ON iot_observed_event(device_node_id,id DESC);
CREATE TABLE iot_aggregate_telemetry (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sampled_at TIMESTAMP NOT NULL, property_id INTEGER NOT NULL REFERENCES iot_interaction_instance(id),
    device_node_id INTEGER NOT NULL REFERENCES iot_node(id), tenant_id INTEGER,
    configuration_revision TEXT NOT NULL, identifier TEXT NOT NULL, value TEXT, raw_value TEXT,
    quality TEXT NOT NULL, source_time TIMESTAMP, error TEXT, provenance TEXT
);
CREATE INDEX idx_iot_telemetry_device_time ON iot_aggregate_telemetry(device_node_id,sampled_at DESC,id DESC);
CREATE INDEX idx_iot_telemetry_property_time ON iot_aggregate_telemetry(property_id,sampled_at DESC);
CREATE TABLE iot_aggregate_latest (
    property_id INTEGER PRIMARY KEY REFERENCES iot_interaction_instance(id),
    device_node_id INTEGER NOT NULL REFERENCES iot_node(id), sampled_at TIMESTAMP NOT NULL,
    identifier TEXT NOT NULL, value TEXT, raw_value TEXT, quality TEXT NOT NULL, source_time TIMESTAMP, error TEXT
);
CREATE TABLE iot_connection_collection_state (
    device_node_id INTEGER NOT NULL REFERENCES iot_node(id), connection_id INTEGER NOT NULL REFERENCES iot_connection(id),
    configuration_revision TEXT NOT NULL, last_attempt_at TIMESTAMP, last_success_at TIMESTAMP,
    next_poll_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    failures INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'WAITING', error TEXT,
    PRIMARY KEY(device_node_id,connection_id)
);
CREATE TABLE iot_simulator_configuration (
    simulator_id INTEGER PRIMARY KEY REFERENCES iot_simulator(id), revision INTEGER NOT NULL DEFAULT 0,
    configuration TEXT NOT NULL, updated_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE TABLE iot_simulator_run (
    id TEXT PRIMARY KEY NOT NULL, simulator_id INTEGER NOT NULL REFERENCES iot_simulator(id),
    configuration TEXT NOT NULL, endpoint TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'RUNNING', process_id TEXT NOT NULL,
    started_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    heartbeat_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000), stopped_at TIMESTAMP
);
CREATE UNIQUE INDEX idx_iot_simulator_active ON iot_simulator_run(simulator_id) WHERE state='RUNNING';
CREATE TABLE iot_simulator_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL REFERENCES iot_simulator_run(id),
    kind TEXT NOT NULL, payload TEXT NOT NULL, observed_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX idx_iot_simulator_log_run ON iot_simulator_log(run_id,id DESC);
CREATE TABLE iot_simulator_link (
    owner_id INTEGER NOT NULL REFERENCES iot_node(id), connection_id INTEGER NOT NULL REFERENCES iot_connection(id),
    simulator_id INTEGER NOT NULL REFERENCES iot_simulator(id), PRIMARY KEY(owner_id,connection_id)
);

CREATE VIEW iot_device_product_link AS
SELECT d.source_id AS device_id,p.source_id AS product_id FROM base_node_relation l
JOIN iot_node d ON d.id=l.from_node_id JOIN iot_node p ON p.id=l.to_node_id
WHERE l.relation='PRODUCT' AND d.source_type='iot_device' AND p.source_type='iot_product';
CREATE VIEW iot_group AS
SELECT n.id,c.name,NULL AS description,0 AS sort FROM iot_node n
JOIN iot_device_category c ON n.source_type='iot_device_category' AND n.source_id=c.id
UNION ALL
SELECT n.id,c.name,NULL,COALESCE(c.sort,0) FROM iot_node n
JOIN iot_product_category c ON n.source_type='iot_product_category' AND n.source_id=c.id;
CREATE VIEW iot_asset_relation AS
SELECT from_node_id,to_node_id,relation FROM base_node_relation
UNION
SELECT c.id,d.id,'CLASSIFIES' FROM device_category_mapping m
JOIN iot_node c ON c.source_type='iot_device_category' AND c.source_id=m.iot_device_category_do_id
JOIN iot_node d ON d.source_type='iot_device' AND d.source_id=m.device_id
UNION
SELECT c.id,p.id,'CLASSIFIES' FROM iot_product source
JOIN iot_node c ON c.source_type='iot_product_category' AND c.source_id=source.category_id
JOIN iot_node p ON p.source_type='iot_product' AND p.source_id=source.id
UNION
SELECT n.id,p.id,'PROJECT' FROM (
    SELECT 'iot_device' source_type,id,project_id FROM iot_device
    UNION ALL SELECT 'iot_product',id,project_id FROM iot_product
) source JOIN iot_node n ON n.source_type=source.source_type AND n.source_id=source.id
JOIN iot_node p ON p.source_type='iot_project' AND p.source_id=source.project_id;

CREATE TRIGGER trg_iot_device_node_insert AFTER INSERT ON iot_device BEGIN
    INSERT INTO iot_node(kind,source_type,source_id,archived) VALUES('DEVICE','iot_device',NEW.id,NEW.deleted<>0);
END;
CREATE TRIGGER trg_iot_device_node_update AFTER UPDATE ON iot_device BEGIN
    UPDATE iot_node SET archived=NEW.deleted<>0 WHERE source_type='iot_device' AND source_id=NEW.id;
END;
CREATE TRIGGER trg_iot_device_node_delete AFTER DELETE ON iot_device BEGIN
    UPDATE iot_node SET archived=1 WHERE source_type='iot_device' AND source_id=OLD.id;
END;
CREATE TRIGGER trg_iot_product_node_insert AFTER INSERT ON iot_product BEGIN
    INSERT INTO iot_node(kind,source_type,source_id,archived) VALUES('PRODUCT','iot_product',NEW.id,NEW.deleted<>0);
END;
CREATE TRIGGER trg_iot_product_node_update AFTER UPDATE ON iot_product BEGIN
    UPDATE iot_node SET archived=NEW.deleted<>0 WHERE source_type='iot_product' AND source_id=NEW.id;
END;
CREATE TRIGGER trg_iot_product_node_delete AFTER DELETE ON iot_product BEGIN
    UPDATE iot_node SET archived=1 WHERE source_type='iot_product' AND source_id=OLD.id;
END;
CREATE TRIGGER trg_iot_device_category_insert AFTER INSERT ON iot_device_category BEGIN
    INSERT INTO iot_node(kind,source_type,source_id) VALUES('GROUP','iot_device_category',NEW.id);
END;
CREATE TRIGGER trg_iot_device_category_delete AFTER DELETE ON iot_device_category BEGIN
    UPDATE iot_node SET archived=1 WHERE source_type='iot_device_category' AND source_id=OLD.id;
END;
CREATE TRIGGER trg_iot_product_category_insert AFTER INSERT ON iot_product_category BEGIN
    INSERT INTO iot_node(kind,source_type,source_id) VALUES('GROUP','iot_product_category',NEW.id);
END;
CREATE TRIGGER trg_iot_product_category_delete AFTER DELETE ON iot_product_category BEGIN
    UPDATE iot_node SET archived=1 WHERE source_type='iot_product_category' AND source_id=OLD.id;
END;
CREATE TRIGGER trg_iot_project_insert AFTER INSERT ON iot_project BEGIN
    INSERT INTO iot_node(kind,source_type,source_id) VALUES('PROJECT','iot_project',NEW.id);
END;
CREATE TRIGGER trg_iot_project_delete AFTER DELETE ON iot_project BEGIN
    UPDATE iot_node SET archived=1 WHERE source_type='iot_project' AND source_id=OLD.id;
END;
