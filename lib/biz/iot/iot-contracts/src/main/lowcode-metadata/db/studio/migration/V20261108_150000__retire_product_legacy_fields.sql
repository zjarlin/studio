-- 产品表单里的数据格式、联网方式、产品配置、生产厂家、使用场景、产品状态、设备认证方式
-- 都是旧模板遗留的登记项：协议与物模型在装配页维护，连接方式在设备的连接里维护，
-- 启用状态由装配的采集开关表达，设备认证走连接凭据。这些字段不再出现在表单/列表/筛选里，
-- 也不再写回；列本身保留，历史数据仍可读。
UPDATE lowcode_field field
SET form_visible = false,
    list_visible = false,
    create_writable = false,
    update_writable = false,
    update_time = TIMESTAMP '2026-11-08 15:00:00'
FROM lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotProduct'
  AND field.field_code IN ('dataFormat', 'netType', 'config', 'manufacturer', 'useScenarios', 'state', 'authType');

-- 列表筛选同步去掉只服务旧字段的「生产厂家」与「设备认证方式」。
DELETE FROM lowcode_query query
USING lowcode_model model
WHERE query.model_id = model.id
  AND model.model_code = 'iotProduct'
  AND query.query_code IN ('manufacturer', 'authType');

UPDATE lowcode_model
SET update_time = TIMESTAMP '2026-11-08 15:00:00',
    version = version + 1
WHERE model_code = 'iotProduct';

-- Excel 导入/导出模板也只保留还能写入的列：退役字段留在模板里会让人以为可以填。
UPDATE lowcode_model AS model
SET route_config = jsonb_set(
        jsonb_set(model.route_config, '{excel,importColumns}', (
            SELECT COALESCE(jsonb_agg(column_value ORDER BY position), '[]'::JSONB)
            FROM jsonb_array_elements(model.route_config #> '{excel,importColumns}')
                WITH ORDINALITY AS column_entry(column_value, position)
            WHERE column_value ->> 'name'
                NOT IN ('dataFormat', 'netType', 'config', 'manufacturer', 'useScenarios', 'state', 'authType')
        )),
        '{excel,exportColumns}', (
            SELECT COALESCE(jsonb_agg(column_value ORDER BY position), '[]'::JSONB)
            FROM jsonb_array_elements(model.route_config #> '{excel,exportColumns}')
                WITH ORDINALITY AS column_entry(column_value, position)
            WHERE column_value ->> 'name'
                NOT IN ('dataFormat', 'netType', 'config', 'manufacturer', 'useScenarios', 'state', 'authType')
        )
    ),
    update_time = TIMESTAMP '2026-11-08 15:00:00',
    version = version + 1
WHERE model.model_code = 'iotProduct';
