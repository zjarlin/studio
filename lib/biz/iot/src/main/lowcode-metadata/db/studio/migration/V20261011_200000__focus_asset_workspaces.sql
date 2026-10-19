-- 列表聚焦资产识别与产品归属，配置和位置资料仍在详情中维护。
UPDATE lowcode_field f
SET list_visible = CASE
    WHEN m.model_code = 'iotDevice' THEN f.field_code = 'deviceKey'
    ELSE f.field_code IN ('productKey', 'model', 'state')
END
FROM lowcode_model m
WHERE f.model_id = m.id AND m.model_code IN ('iotDevice', 'iotProduct');

UPDATE lowcode_relation r
SET list_visible = m.model_code = 'iotDevice' AND r.relation_code = 'product'
FROM lowcode_model m
WHERE r.model_id = m.id AND m.model_code IN ('iotDevice', 'iotProduct');

-- 常用筛选前置，不改变现有查询参数和后端契约。
UPDATE lowcode_query q
SET order_no = CASE q.query_code
    WHEN 'deviceName' THEN -40
    WHEN 'name' THEN -40
    WHEN 'status' THEN -30
    WHEN 'serialNumber' THEN -20
    WHEN 'industryType' THEN -10
    ELSE q.order_no
END
FROM lowcode_model m
WHERE q.model_id = m.id AND m.model_code IN ('iotDevice', 'iotProduct');

-- 采集状态和通信时间由运行时维护，不在基本资料表单中手工填写。
UPDATE lowcode_field f SET form_visible = false
FROM lowcode_model m
WHERE f.model_id = m.id AND m.model_code = 'iotDevice'
  AND f.field_code IN ('deviceStatus', 'activeTime', 'onlineTime', 'offlineTime');

UPDATE lowcode_model
SET route_config = jsonb_set(
    jsonb_set(route_config, '{detailWorkspace,summary}',
      '[{"label":"设备名称","propertyPath":"name"},
        {"label":"设备唯一标识","propertyPath":"deviceKey"},
        {"label":"所属产品","propertyPath":"product.name"}]'::jsonb),
    '{detailWorkspace,tabs}',
    (SELECT jsonb_agg(tab ORDER BY CASE WHEN tab->>'tabCode' = 'observations' THEN 0 ELSE ord END)
       FROM jsonb_array_elements(route_config#>'{detailWorkspace,tabs}') WITH ORDINALITY AS t(tab, ord)))
WHERE model_code = 'iotDevice';

-- 基本资料使用单行摘要，图片仍可在更多信息中编辑，避免空图片占据采集视区。
UPDATE lowcode_model
SET route_config = jsonb_set(
    jsonb_set(route_config, '{detailWorkspace,imageProperty}', 'null'::jsonb),
    '{detailWorkspace,summaryColumns}', '4'::jsonb)
WHERE model_code IN ('iotDevice', 'iotProduct');
