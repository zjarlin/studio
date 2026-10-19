-- 设备列表的查询条件过多：设备激活时间、设备详细地址、设备唯一标识并不常用，
-- 反而挤占首个筛选行。移除这三条 lowcode_query / lowcode_query_condition，
-- 生成器将按剩余元数据重建列表页（名称条件常显，其后最多 3 项常显，其余折叠）。
DELETE FROM ${studioSchema}.lowcode_query_condition
WHERE query_id IN (
    SELECT id FROM ${studioSchema}.lowcode_query
    WHERE model_id = (SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotDevice')
      AND query_code IN ('activeTime', 'address', 'deviceKey')
);

DELETE FROM ${studioSchema}.lowcode_query
WHERE model_id = (SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotDevice')
  AND query_code IN ('activeTime', 'address', 'deviceKey');

UPDATE ${studioSchema}.lowcode_model
SET version = version + 1,
    update_time = TIMESTAMP '2026-10-06 10:00:00'
WHERE model_code = 'iotDevice';
