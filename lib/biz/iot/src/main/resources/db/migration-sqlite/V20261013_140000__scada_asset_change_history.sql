-- 组态资产变更历史：追加式审计，记录每次写入是谁、在什么时候、把哪个资产改成了第几版。
-- 只追加不修改：删除资产（归档）也落一条 DELETE，历史保留可追溯。
CREATE TABLE iot_scada_asset_change (
    id BIGINT PRIMARY KEY,
    asset_id BIGINT NOT NULL,
    project_id BIGINT NOT NULL,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(80) NOT NULL,
    name VARCHAR(80) NOT NULL,
    kind VARCHAR(16) NOT NULL,
    action VARCHAR(16) NOT NULL,
    revision BIGINT NOT NULL,
    operator_id BIGINT,
    changed_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    CONSTRAINT iot_scada_asset_change_action CHECK (action IN ('CREATE', 'UPDATE', 'DELETE'))
);

-- 按项目+时间倒序查最近的变更，以及按资产查自己的历史。
CREATE INDEX idx_scada_asset_change_project ON iot_scada_asset_change(project_id, tenant_id, changed_at DESC, id DESC);
CREATE INDEX idx_scada_asset_change_asset ON iot_scada_asset_change(asset_id, changed_at DESC, id DESC);
