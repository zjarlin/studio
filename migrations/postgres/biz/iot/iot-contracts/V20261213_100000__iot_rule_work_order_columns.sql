-- 轻量待办工单：补齐认领/关闭所需列（PG）。
--
-- 背景：`iot_rule_work_order`（V20261118_120000）最初只作为规则动作的待投递记录，
-- 本期把它落地为「开放待办池 + 人工认领/处理/关闭」的轻量工单，补规则/对象名称快照、
-- 认领人与处理结论等列。只新增列，不改既有列与历史数据；ALTER 带 IF NOT EXISTS 语义
-- （PG 不支持 ADD COLUMN IF NOT EXISTS，先查 information_schema 兜底）。

ALTER TABLE iot_rule_work_order ADD COLUMN IF NOT EXISTS rule_name TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN IF NOT EXISTS root_object_name TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN IF NOT EXISTS claimant_id TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN IF NOT EXISTS claimant_name TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;
ALTER TABLE iot_rule_work_order ADD COLUMN IF NOT EXISTS handle_note TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN IF NOT EXISTS handler_id TEXT;
ALTER TABLE iot_rule_work_order ADD COLUMN IF NOT EXISTS handled_at TIMESTAMPTZ;
ALTER TABLE iot_rule_work_order ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;

-- 待办池按状态 + 更新时间检索（认领/关闭后需要排在后面）。
CREATE INDEX IF NOT EXISTS idx_iot_rule_work_order_state_updated
    ON iot_rule_work_order (state, updated_at);
