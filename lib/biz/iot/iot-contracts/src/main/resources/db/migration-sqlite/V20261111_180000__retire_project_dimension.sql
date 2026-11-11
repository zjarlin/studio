-- 退役「业务项目」维度：租户（tenant）成为唯一的数据隔离维度。与 PostgreSQL 迁移
-- V20261111_180000 保持同一语义，只是按 SQLite 的能力改写：
--   * SQLite 3.35+ 支持 DROP COLUMN，但带 PRIMARY KEY 或引用约束的列不能直接删，
--     所以 `iot_scada_state` 走整表重建；其余表先摘索引/视图/触发器再 DROP COLUMN。
--   * 触发器原先写 iot_node 时不带 tenant_id，这里一并重建成带租户的版本。
--   * `iot_project` 表保留为空表（biz-project 基线迁移会重建它），只摘掉图触发器。

-- 0. 图侧先脱钩：项目节点不再产生，资产节点改由带 tenant_id 的触发器维护。
DROP TRIGGER IF EXISTS trg_iot_project_insert;
DROP TRIGGER IF EXISTS trg_iot_project_delete;
DROP TRIGGER IF EXISTS trg_iot_device_node_insert;
DROP TRIGGER IF EXISTS trg_iot_device_node_update;
DROP TRIGGER IF EXISTS trg_iot_device_node_delete;
DROP TRIGGER IF EXISTS trg_iot_product_node_insert;
DROP TRIGGER IF EXISTS trg_iot_product_node_update;
DROP TRIGGER IF EXISTS trg_iot_product_node_delete;
DROP TRIGGER IF EXISTS trg_iot_scada_asset_node_insert;
DROP TRIGGER IF EXISTS trg_iot_scada_asset_node_update;
DROP TRIGGER IF EXISTS trg_iot_scada_asset_node_delete;
-- 关系视图引用了 project_id，删列前必须先拆掉。
DROP VIEW IF EXISTS iot_asset_relation;

-- 1. 两个业务租户（幂等）。status=0 与既有租户一致（正常）。
--    测试类路径只装配 iot-contracts 自身（不含 system-tenant 模块），那里没有 system_tenant 表，
--    所以补一个最小结构兜底：真实模块的基线迁移版本更早，正常部署时它已建表，IF NOT EXISTS 会跳过。
CREATE TABLE IF NOT EXISTS system_tenant (
    id            INTEGER NOT NULL PRIMARY KEY,
    name          TEXT    NOT NULL,
    status        INTEGER NOT NULL,
    create_time   TIMESTAMP NOT NULL,
    account_count INTEGER
);
INSERT INTO system_tenant (id, name, status, create_time, account_count)
VALUES (2001, '天津北玻', 0, CURRENT_TIMESTAMP, 100),
       (2002, '水处理厂', 0, CURRENT_TIMESTAMP, 100)
ON CONFLICT (id) DO NOTHING;

-- 2. 补齐缺失的租户列。
ALTER TABLE iot_device ADD COLUMN tenant_id INTEGER;
ALTER TABLE iot_product ADD COLUMN tenant_id INTEGER;
ALTER TABLE iot_patrol_task ADD COLUMN tenant_id INTEGER;

-- 3. 存量数据整体归入 2001（天津北玻）：桌面上此前只有一个工地。
UPDATE iot_scada_asset SET tenant_id = 2001 WHERE tenant_id = 1;
UPDATE iot_scada_state SET tenant_id = 2001 WHERE tenant_id = 1;
UPDATE iot_scada_asset_change SET tenant_id = 2001 WHERE tenant_id = 1;
UPDATE iot_scada_variable_latest SET tenant_id = 2001 WHERE tenant_id = 1;
UPDATE iot_scada_variable_history SET tenant_id = 2001 WHERE tenant_id = 1;
UPDATE iot_device SET tenant_id = 2001 WHERE tenant_id IS NULL;
UPDATE iot_product SET tenant_id = 2001 WHERE tenant_id IS NULL;
UPDATE iot_patrol_task SET tenant_id = 2001 WHERE tenant_id IS NULL;
UPDATE iot_patrol_plan SET tenant_id = 2001 WHERE tenant_id IS NULL;

-- 4. 图节点同步。
UPDATE iot_node SET tenant_id = 2001
    WHERE tenant_id IS NULL
      AND source_type IN ('iot_device', 'iot_product', 'iot_device_category', 'iot_product_category');
UPDATE iot_node SET tenant_id = 2001 WHERE source_type = 'iot_scada_asset' AND tenant_id = 1;

-- 5. 先摘索引：索引里引用了 project_id，DROP COLUMN 时会因索引失效而报错。
DROP INDEX IF EXISTS uk_iot_scada_asset_code;
DROP INDEX IF EXISTS idx_iot_scada_asset_project;
DROP INDEX IF EXISTS idx_scada_latest_project;
DROP INDEX IF EXISTS idx_scada_history_retention;
DROP INDEX IF EXISTS idx_scada_asset_change_project;

-- 6. 删列。`iot_scada_state` 的 project_id 在主键里，放到下一步整表重建。
ALTER TABLE iot_device DROP COLUMN project_id;
ALTER TABLE iot_product DROP COLUMN project_id;
ALTER TABLE iot_patrol_plan DROP COLUMN project_id;
ALTER TABLE iot_patrol_task DROP COLUMN project_id;
ALTER TABLE iot_scada_asset DROP COLUMN project_id;
ALTER TABLE iot_scada_variable_latest DROP COLUMN project_id;
ALTER TABLE iot_scada_variable_history DROP COLUMN project_id;
ALTER TABLE iot_scada_asset_change DROP COLUMN project_id;

-- 7. `iot_scada_state` 重建：主键从 (project_id, tenant_id) 收成 (tenant_id)。
--    每租户只有一份组态运行配置，重建时按租户去重（保留序号最小的那一行）。
CREATE TABLE iot_scada_state_rebuild (
    tenant_id INTEGER NOT NULL PRIMARY KEY,
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
    layout TEXT NOT NULL DEFAULT '{}',
    enabled BOOLEAN NOT NULL DEFAULT false,
    interval_millis BIGINT NOT NULL DEFAULT 1000,
    history_enabled BOOLEAN NOT NULL DEFAULT true,
    retention_days INTEGER NOT NULL DEFAULT 30,
    next_run_at BIGINT NOT NULL DEFAULT 0,
    run_token VARCHAR(36),
    lease_until BIGINT NOT NULL DEFAULT 0,
    last_run_at BIGINT,
    last_error TEXT
);
INSERT INTO iot_scada_state_rebuild(tenant_id, revision, layout, enabled, interval_millis, history_enabled,
                                   retention_days, next_run_at, run_token, lease_until, last_run_at, last_error)
SELECT s.tenant_id, s.revision, s.layout, s.enabled, s.interval_millis, s.history_enabled,
       s.retention_days, s.next_run_at, s.run_token, s.lease_until, s.last_run_at, s.last_error
FROM iot_scada_state s
WHERE s.rowid = (SELECT MIN(b.rowid) FROM iot_scada_state b WHERE b.tenant_id = s.tenant_id);
DROP TABLE iot_scada_state;
ALTER TABLE iot_scada_state_rebuild RENAME TO iot_scada_state;
CREATE INDEX idx_scada_runtime_due ON iot_scada_state(enabled, next_run_at, lease_until);

-- 8. 索引换成租户版本。设备编码此前是全局唯一（跨租户撞车），改成租户内唯一。
CREATE UNIQUE INDEX uk_iot_scada_asset_code ON iot_scada_asset(tenant_id, kind, code) WHERE deleted = 0;
CREATE INDEX idx_iot_scada_asset_tenant ON iot_scada_asset(tenant_id, deleted);
CREATE INDEX idx_scada_latest_tenant ON iot_scada_variable_latest(tenant_id);
CREATE INDEX idx_scada_history_retention ON iot_scada_variable_history(tenant_id, recorded_at);
CREATE INDEX idx_scada_asset_change_tenant ON iot_scada_asset_change(tenant_id, changed_at DESC, id DESC);
CREATE INDEX idx_iot_device_tenant ON iot_device(tenant_id, deleted);
CREATE INDEX idx_iot_product_tenant ON iot_product(tenant_id, deleted);
CREATE INDEX idx_iot_patrol_task_tenant ON iot_patrol_task(tenant_id, deleted);

-- 9. 触发器重建成写 tenant_id 的版本。
CREATE TRIGGER trg_iot_device_node_insert AFTER INSERT ON iot_device BEGIN
    INSERT INTO iot_node(kind, source_type, source_id, tenant_id, archived)
    VALUES('DEVICE', 'iot_device', NEW.id, NEW.tenant_id, NEW.deleted <> 0);
END;
CREATE TRIGGER trg_iot_device_node_update AFTER UPDATE ON iot_device BEGIN
    UPDATE iot_node SET archived = NEW.deleted <> 0, tenant_id = NEW.tenant_id
    WHERE source_type = 'iot_device' AND source_id = NEW.id;
END;
CREATE TRIGGER trg_iot_device_node_delete AFTER DELETE ON iot_device BEGIN
    UPDATE iot_node SET archived = 1 WHERE source_type = 'iot_device' AND source_id = OLD.id;
END;
CREATE TRIGGER trg_iot_product_node_insert AFTER INSERT ON iot_product BEGIN
    INSERT INTO iot_node(kind, source_type, source_id, tenant_id, archived)
    VALUES('PRODUCT', 'iot_product', NEW.id, NEW.tenant_id, NEW.deleted <> 0);
END;
CREATE TRIGGER trg_iot_product_node_update AFTER UPDATE ON iot_product BEGIN
    UPDATE iot_node SET archived = NEW.deleted <> 0, tenant_id = NEW.tenant_id
    WHERE source_type = 'iot_product' AND source_id = NEW.id;
END;
CREATE TRIGGER trg_iot_product_node_delete AFTER DELETE ON iot_product BEGIN
    UPDATE iot_node SET archived = 1 WHERE source_type = 'iot_product' AND source_id = OLD.id;
END;
CREATE TRIGGER trg_iot_scada_asset_node_insert AFTER INSERT ON iot_scada_asset BEGIN
    INSERT INTO iot_node(kind, source_type, source_id, tenant_id, archived)
    VALUES('SCADA_' || NEW.kind, 'iot_scada_asset', NEW.id, NEW.tenant_id, NEW.deleted <> 0);
END;
CREATE TRIGGER trg_iot_scada_asset_node_update AFTER UPDATE ON iot_scada_asset BEGIN
    UPDATE iot_node SET archived = NEW.deleted <> 0, tenant_id = NEW.tenant_id
    WHERE source_type = 'iot_scada_asset' AND source_id = NEW.id;
END;
CREATE TRIGGER trg_iot_scada_asset_node_delete AFTER DELETE ON iot_scada_asset BEGIN
    UPDATE iot_node SET archived = 1 WHERE source_type = 'iot_scada_asset' AND source_id = OLD.id;
END;

-- 10. 关系视图：删掉 PROJECT 段，保留基础边与两条 CLASSIFIES 段。
CREATE VIEW iot_asset_relation AS
SELECT from_node_id, to_node_id, relation FROM base_node_relation
UNION
SELECT c.id, d.id, 'CLASSIFIES' FROM device_category_mapping m
JOIN iot_node c ON c.source_type = 'iot_device_category' AND c.source_id = m.iot_device_category_do_id
JOIN iot_node d ON d.source_type = 'iot_device' AND d.source_id = m.device_id
UNION
SELECT c.id, p.id, 'CLASSIFIES' FROM iot_product source
JOIN iot_node c ON c.source_type = 'iot_product_category' AND c.source_id = source.category_id
JOIN iot_node p ON p.source_type = 'iot_product' AND p.source_id = source.id;

-- 11. 项目成员关系表与项目节点都没有消费者了。
DROP TABLE IF EXISTS iot_project_do_user_mapping;
DELETE FROM iot_node WHERE source_type = 'iot_project';
