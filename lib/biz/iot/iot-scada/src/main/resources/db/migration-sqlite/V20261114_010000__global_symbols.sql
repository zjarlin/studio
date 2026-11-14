-- 图元成为全局定义，原 tenant_id 仅保留来源审计；不改主键、内容、历史和快照。
-- 先执行下列预检；返回行时必须先人工决定冲突处理，禁止覆盖或按 code 折叠。
-- SELECT id,tenant_id,code FROM iot_scada_asset WHERE kind='SYMBOL' AND deleted=0
-- AND code IN (SELECT code FROM iot_scada_asset WHERE kind='SYMBOL' AND deleted=0 GROUP BY code HAVING count(*)>1)
-- ORDER BY code,tenant_id,id;
-- 唯一索引会在重复 code 时原子拒绝迁移，所有资产完整保留。
CREATE UNIQUE INDEX uk_iot_scada_global_symbol_code ON iot_scada_asset(code)
WHERE kind='SYMBOL' AND deleted=0;
