-- 退役「业务项目」维度：租户（tenant）成为唯一的数据隔离维度。
--
-- 背景：`iot_project` 曾是租户内部的一层项目分组，但它没有 `tenant_id`，
-- 无法证明归属，导致超管跨租户代访问时只能一律拒绝。产品上也不存在
-- 「一个租户多个项目」的需求 —— 一个租户就是一套工地/一座厂。
-- 因此把原「天津北玻」「猛矿业氨氮废水处理」这类项目提升为独立租户。
--
-- 本迁移做四件事：
--   1. 建两个业务租户（天津北玻 2001、水处理厂 2002）；
--   2. 给此前没有租户维度的资产表补 `tenant_id`，并整体归入 2001；
--   3. 删掉 9 张表的 `project_id` 列、指向 `iot_project` 的外键、相关索引；
--   4. 重写 `iot_register_asset_node()` 写入 `tenant_id`，并从资产关系视图里摘掉 PROJECT 段。
--
-- 注意：`iot_project` 表本身保留为空表。`V1000.38035534*` 系列迁移会用
-- `CREATE TABLE IF NOT EXISTS` 重放它，删表会在新库重放时被重建，反而制造混乱。

-- 1. 项目节点不再需要。先摘触发器，避免后续删列/删节点时又写回 PROJECT 节点。
DROP TRIGGER IF EXISTS trg_iot_project_node ON iot_project;

-- 2. 两个业务租户（幂等）。status=0 与既有租户一致（正常）。
INSERT INTO system_tenant(create_time, id, status, name, account_count) VALUES
    (CURRENT_TIMESTAMP, 2001, 0, '天津北玻', 100),
    (CURRENT_TIMESTAMP, 2002, 0, '水处理厂', 100)
ON CONFLICT (id) DO NOTHING;

-- 3. 补齐缺失的租户列。`iot_device` / `iot_product` / `iot_patrol_task` 此前只有
--    project_id 没有 tenant_id；`iot_patrol_plan` 的 tenant_id 可为空。
ALTER TABLE iot_device ADD COLUMN IF NOT EXISTS tenant_id BIGINT;
ALTER TABLE iot_product ADD COLUMN IF NOT EXISTS tenant_id BIGINT;
ALTER TABLE iot_patrol_task ADD COLUMN IF NOT EXISTS tenant_id BIGINT;

-- 4. 存量数据整体归入 2001（天津北玻）。
--    组态资产此前属于 tenant 1 的项目；设备/产品/巡检也都由该租户的人维护，
--    所以资产与设备必须落在同一个租户，否则位号无法再引用设备。
UPDATE iot_scada_asset SET tenant_id = 2001 WHERE tenant_id = 1;
UPDATE iot_scada_state SET tenant_id = 2001 WHERE tenant_id = 1;
UPDATE iot_scada_asset_change SET tenant_id = 2001 WHERE tenant_id = 1;
UPDATE iot_scada_variable_latest SET tenant_id = 2001 WHERE tenant_id = 1;
UPDATE iot_scada_variable_history SET tenant_id = 2001 WHERE tenant_id = 1;
UPDATE iot_device SET tenant_id = 2001 WHERE tenant_id IS NULL;
UPDATE iot_product SET tenant_id = 2001 WHERE tenant_id IS NULL;
UPDATE iot_patrol_task SET tenant_id = 2001 WHERE tenant_id IS NULL;
UPDATE iot_patrol_plan SET tenant_id = 2001 WHERE tenant_id IS NULL;

-- 5. 图节点同步：设备/产品/分类/组态资产的节点此前没有租户或为 1。
UPDATE iot_node SET tenant_id = 2001
    WHERE tenant_id IS NULL
      AND source_type IN ('iot_device', 'iot_product', 'iot_device_category', 'iot_product_category');
UPDATE iot_node SET tenant_id = 2001 WHERE source_type = 'iot_scada_asset' AND tenant_id = 1;

-- 6. 图登记函数写入 tenant_id：租户隔离从此在图上可见，不再依赖业务表 JOIN。
CREATE OR REPLACE FUNCTION iot_register_asset_node() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='DELETE' THEN
        UPDATE iot_node SET archived=true WHERE source_type=TG_TABLE_NAME AND source_id=OLD.id;
        RETURN OLD;
    END IF;
    INSERT INTO iot_node(kind,source_type,source_id,tenant_id,archived)
        VALUES(
            TG_ARGV[0],
            TG_TABLE_NAME,
            NEW.id,
            (to_jsonb(NEW)->>'tenant_id')::bigint,
            COALESCE((to_jsonb(NEW)->>'deleted')::integer,0)<>0
        )
        ON CONFLICT(source_type,source_id) DO UPDATE
        SET archived=EXCLUDED.archived, tenant_id=EXCLUDED.tenant_id;
    RETURN NEW;
END;
$$;

-- 7. 视图先拆：`iot_asset_relation` 的 PROJECT 段引用了这些 project_id 列，
--    不先 DROP 视图，后面的 DROP COLUMN 会因为依赖而失败。
DROP VIEW IF EXISTS iot_asset_relation;

-- 7.1 摘掉指向 iot_project 的外键，再删 project_id 列。
ALTER TABLE iot_scada_asset DROP CONSTRAINT IF EXISTS iot_scada_asset_project_id_fkey;
ALTER TABLE iot_scada_state DROP CONSTRAINT IF EXISTS iot_scada_state_project_id_fkey;

ALTER TABLE iot_scada_asset DROP COLUMN IF EXISTS project_id;
ALTER TABLE iot_scada_state DROP COLUMN IF EXISTS project_id;
ALTER TABLE iot_scada_asset_change DROP COLUMN IF EXISTS project_id;
ALTER TABLE iot_scada_variable_latest DROP COLUMN IF EXISTS project_id;
ALTER TABLE iot_scada_variable_history DROP COLUMN IF EXISTS project_id;
ALTER TABLE iot_device DROP COLUMN IF EXISTS project_id;
ALTER TABLE iot_product DROP COLUMN IF EXISTS project_id;
ALTER TABLE iot_patrol_plan DROP COLUMN IF EXISTS project_id;
ALTER TABLE iot_patrol_task DROP COLUMN IF EXISTS project_id;

-- 8. 重建索引：凡是 project_id 在前导位的索引都要换成 tenant_id 版本。
DROP INDEX IF EXISTS uk_iot_scada_asset_code;
CREATE UNIQUE INDEX uk_iot_scada_asset_code
    ON iot_scada_asset(tenant_id, kind, code) WHERE deleted = 0;

DROP INDEX IF EXISTS idx_iot_scada_asset_project;
CREATE INDEX idx_iot_scada_asset_tenant ON iot_scada_asset(tenant_id, deleted);

DROP INDEX IF EXISTS idx_scada_latest_project;
CREATE INDEX idx_scada_latest_tenant ON iot_scada_variable_latest(tenant_id);

DROP INDEX IF EXISTS idx_scada_history_retention;
CREATE INDEX idx_scada_history_retention ON iot_scada_variable_history(tenant_id, recorded_at);

DROP INDEX IF EXISTS idx_scada_asset_change_project;
CREATE INDEX idx_scada_asset_change_tenant
    ON iot_scada_asset_change(tenant_id, changed_at DESC, id DESC);

-- 设备编码的唯一性此前是全局的（跨租户撞车），改成租户内唯一。
DROP INDEX IF EXISTS uk_iot_device_device_key;
CREATE UNIQUE INDEX uk_iot_device_device_key
    ON iot_device(tenant_id, device_key) WHERE device_key IS NOT NULL AND device_key <> '';

CREATE INDEX IF NOT EXISTS idx_iot_device_tenant ON iot_device(tenant_id, deleted);
CREATE INDEX IF NOT EXISTS idx_iot_product_tenant ON iot_product(tenant_id, deleted);
CREATE INDEX IF NOT EXISTS idx_iot_patrol_task_tenant ON iot_patrol_task(tenant_id, deleted);

-- 9. `iot_scada_state` 的主键从 (project_id, tenant_id) 收成 (tenant_id)。
--    每租户只有一份组态运行配置，所以必须先保证 (tenant_id) 唯一。
DELETE FROM iot_scada_state a
    USING iot_scada_state b
    WHERE a.tenant_id = b.tenant_id AND a.ctid < b.ctid;
ALTER TABLE iot_scada_state DROP CONSTRAINT IF EXISTS iot_scada_state_pkey;
ALTER TABLE iot_scada_state ADD PRIMARY KEY (tenant_id);

-- 10. 资产关系视图：删掉 PROJECT 段，保留基础边与两条 CLASSIFIES 段。
CREATE OR REPLACE VIEW iot_asset_relation AS
SELECT from_node_id,to_node_id,relation FROM base_node_relation
UNION
SELECT c.id,d.id,'CLASSIFIES' FROM device_category_mapping m
JOIN iot_node c ON c.source_type='iot_device_category' AND c.source_id=m.iot_device_category_do_id
JOIN iot_node d ON d.source_type='iot_device' AND d.source_id=m.device_id
UNION
SELECT c.id,p.id,'CLASSIFIES' FROM iot_product source
JOIN iot_node c ON c.source_type='iot_product_category' AND c.source_id=source.category_id
JOIN iot_node p ON p.source_type='iot_product' AND p.source_id=source.id;

-- 11. 项目成员关系表没有消费者了；项目节点同理。
DROP TABLE IF EXISTS iot_project_do_user_mapping;
DELETE FROM iot_node WHERE source_type = 'iot_project';
