-- 专用同比环比阈值退出通用 IoT；只移除生成元数据，不删除历史业务表。
DELETE FROM ${studioSchema}.lowcode_relation
WHERE target_model_id IN (
    SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotThresholdConfig'
);

-- 功能资源按元数据外键级联删除，避免下一次物化重新生成专用页面和接口。
DELETE FROM ${studioSchema}.library_feature
WHERE feature_code = 'threshold'
  AND library_id IN (
      SELECT id FROM ${studioSchema}.lowcode_definition WHERE code = 'iot' AND definition_type = 'LIBRARY'
  );

UPDATE ${studioSchema}.lowcode_definition
SET version = version + 1, update_time = CURRENT_TIMESTAMP
WHERE code = 'iot' AND definition_type = 'LIBRARY';
