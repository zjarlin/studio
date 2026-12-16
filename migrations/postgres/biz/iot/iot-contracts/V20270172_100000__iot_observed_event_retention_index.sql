-- 事件保留期清理只删除已写规则派发标记的旧行；未派发行必须留给补扫。
-- 部分索引让清理按 received_at 找到过期行，不必扫全表。
CREATE INDEX IF NOT EXISTS idx_iot_observed_event_retention
    ON iot_observed_event (received_at)
    WHERE rule_dispatched_at IS NOT NULL;
