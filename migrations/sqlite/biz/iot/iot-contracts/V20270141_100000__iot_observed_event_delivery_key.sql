-- 为采集事件增加逻辑投递键，消除「事务已提交但调用方未收到确认」后的重复行。
--
-- worker 对一次协议回调生成稳定 UUID；同一事件的所有数据库重试复用它。
-- 不能直接拿 OPC UA EventId 当唯一键：现场合法重放同一 EventId 时会被误合并。
-- 历史行按主键回填，保留既有编号作为各自的投递身份。
--
-- 可空列兼容旧代码的短暂窗口；应用写侧始终写入非空 UUID，唯一索引保证
-- `(device_node_id, delivery_key)` 最多一行。
ALTER TABLE iot_observed_event ADD COLUMN delivery_key TEXT;
UPDATE iot_observed_event
SET delivery_key = 'legacy:' || CAST(id AS TEXT)
WHERE delivery_key IS NULL;
CREATE UNIQUE INDEX ux_iot_observed_event_delivery
ON iot_observed_event(device_node_id, delivery_key);
