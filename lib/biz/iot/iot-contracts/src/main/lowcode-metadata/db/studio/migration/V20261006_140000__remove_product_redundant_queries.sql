-- 产品列表只保留最常用的筛选：产品名称、生产厂家、产品型号（分类树参数 categoryId 依旧隐藏）。
-- 其余查询条件（设备认证方式、产品配置、数据格式、产品描述、设备数量、驱动绑定状态、产品图标、
-- 产品图片、联网方式、产品标识、接入协议编号、备注、产品状态、使用场景）并不常用，删除这些
-- lowcode_query / lowcode_query_condition，生成器按剩余元数据重建列表页。
DELETE FROM ${studioSchema}.lowcode_query_condition
WHERE query_id IN (
    SELECT id FROM ${studioSchema}.lowcode_query
    WHERE model_id = (SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotProduct')
      AND query_code IN (
          'authType', 'config', 'dataFormat', 'description', 'deviceCount', 'driverBindStatus',
          'icon', 'image', 'netType', 'productKey', 'protocolId', 'remark', 'state', 'useScenarios'
      )
);

DELETE FROM ${studioSchema}.lowcode_query
WHERE model_id = (SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotProduct')
  AND query_code IN (
      'authType', 'config', 'dataFormat', 'description', 'deviceCount', 'driverBindStatus',
      'icon', 'image', 'netType', 'productKey', 'protocolId', 'remark', 'state', 'useScenarios'
  );

UPDATE ${studioSchema}.lowcode_model
SET version = version + 1,
    update_time = TIMESTAMP '2026-10-06 14:00:00'
WHERE model_code = 'iotProduct';
