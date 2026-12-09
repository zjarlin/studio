-- 为已提交事件记录规则派发完成时间。
--
-- PostgreSQL 的 identity 编号在事务提交前分配，提交可见顺序不等于编号顺序。
-- 若补扫继续用 `id > cursor`，事务 A 取得 100 后晚提交、事务 B 取得 101 先提交时，
-- 游标越过 101 会永久漏掉 100。持久标记让扫描器按「尚未派发」发现事件，进程重启
-- 后也不依赖内存游标。
--
-- 历史行在升级时回填为 received_at（SQLite 为整数毫秒）：当时没有持久派发状态，
-- 无法追溯哪些规则版本成功；回填避免升级后把整张历史事件表重新送入规则引擎。
-- 新写入行保持 NULL，由补扫器在相关规则版本全部成功（failed=0 且 deferred=0）
-- 后条件更新。
ALTER TABLE iot_observed_event ADD COLUMN rule_dispatched_at TIMESTAMP;
UPDATE iot_observed_event
SET rule_dispatched_at = received_at
WHERE rule_dispatched_at IS NULL;
CREATE INDEX idx_iot_observed_event_pending_rule_dispatch
ON iot_observed_event(id)
WHERE rule_dispatched_at IS NULL;
