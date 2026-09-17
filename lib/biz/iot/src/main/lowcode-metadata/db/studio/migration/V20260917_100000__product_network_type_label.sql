-- 产品页沿用技术模板的联网方式字段；展示文案去掉“设备”前缀，避免与设备实例状态混淆。
UPDATE lowcode_field
SET label='联网方式',
    remark='联网方式。'
WHERE model_id=(SELECT id FROM lowcode_model WHERE model_code='iotProduct')
  AND field_code='netType';

UPDATE lowcode_query
SET label='联网方式。'
WHERE model_id=(SELECT id FROM lowcode_model WHERE model_code='iotProduct')
  AND query_code='netType';

UPDATE lowcode_model
SET version=version+1
WHERE model_code='iotProduct';
