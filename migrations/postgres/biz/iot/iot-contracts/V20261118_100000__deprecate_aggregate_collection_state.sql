-- iot_aggregate_collection_state 是早期按设备维度的采集检查点表。
-- 当前采集统一由 AssemblyRuntime 写 iot_connection_collection_state（按设备+连接维度），
-- 运行时对本表零读写。保留表结构与历史数据供审计，不物理删除，避免破坏历史 schema 假设。
COMMENT ON TABLE iot_aggregate_collection_state IS
    'DEPRECATED: 采集检查点已迁移到 iot_connection_collection_state；本表仅保留历史审计';
