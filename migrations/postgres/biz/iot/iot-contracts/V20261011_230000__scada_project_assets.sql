-- 同一业务项目中的组态资产；图身份稳定，配置提交受修订保护。
CREATE TABLE iot_scada_asset (
    id BIGINT PRIMARY KEY,
    project_id BIGINT NOT NULL REFERENCES iot_project(id),
    tenant_id BIGINT NOT NULL,
    code VARCHAR(80) NOT NULL,
    name VARCHAR(80) NOT NULL,
    kind VARCHAR(20) NOT NULL CHECK (kind IN ('SCREEN','VARIABLE','FUNCTION')),
    content JSONB NOT NULL,
    revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time TIMESTAMP,
    deleted INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_iot_scada_asset_code ON iot_scada_asset(project_id,tenant_id,kind,code) WHERE deleted=0;
CREATE INDEX idx_iot_scada_asset_project ON iot_scada_asset(project_id,tenant_id,deleted);

CREATE TABLE iot_scada_state (
    project_id BIGINT NOT NULL REFERENCES iot_project(id),
    tenant_id BIGINT NOT NULL,
    revision BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0),
    layout JSONB NOT NULL DEFAULT '{}',
    PRIMARY KEY(project_id,tenant_id)
);

CREATE FUNCTION iot_register_scada_asset_node() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='DELETE' THEN
        UPDATE iot_node SET archived=true WHERE source_type='iot_scada_asset' AND source_id=OLD.id;
        RETURN OLD;
    END IF;
    INSERT INTO iot_node(kind,source_type,source_id,tenant_id,archived)
    VALUES('SCADA_' || NEW.kind,'iot_scada_asset',NEW.id,NEW.tenant_id,NEW.deleted<>0)
    ON CONFLICT(source_type,source_id) DO UPDATE SET archived=EXCLUDED.archived;
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_iot_scada_asset_node AFTER INSERT OR UPDATE OR DELETE ON iot_scada_asset
FOR EACH ROW EXECUTE FUNCTION iot_register_scada_asset_node();

-- 目录关系从资产所属项目投影，不向图重复写入 PROJECT 边。
DROP VIEW iot_asset_relation;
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
    UNION ALL SELECT 'iot_scada_asset',id,project_id FROM iot_scada_asset WHERE deleted=0
) source JOIN iot_node n ON n.source_type=source.source_type AND n.source_id=source.id
JOIN iot_node p ON p.source_type='iot_project' AND p.source_id=source.project_id;
