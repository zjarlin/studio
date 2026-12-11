-- 轻量待办工单：补齐认领/关闭所需列（SQLite）。与 PG 版本逐列对齐。

ALTER TABLE iot_rule_work_order ADD COLUMN rule_name TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN root_object_name TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN claimant_id TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN claimant_name TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN claimed_at TIMESTAMP;
ALTER TABLE iot_rule_work_order ADD COLUMN handle_note TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN handler_id TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN handled_at TIMESTAMP;
ALTER TABLE iot_rule_work_order ADD COLUMN updated_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_iot_rule_work_order_state_updated
    ON iot_rule_work_order (state, updated_at);
