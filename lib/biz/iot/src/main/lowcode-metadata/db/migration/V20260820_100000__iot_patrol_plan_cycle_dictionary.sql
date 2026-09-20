-- 巡检计划周期使用展示型字典，保持字段值为稳定的小写编码。
WITH dictionary_data(
    id, dictionary_code, name, generate_enum, owner_model_code, enum_storage
) AS (
    VALUES
        (-2026082010001, 'iot_patrol_plan_cycle_type', '巡检计划周期', FALSE, 'iotPatrolPlan', 'NAME')
)
INSERT INTO lowcode_dictionary (
    id, create_time, update_time, dictionary_code, name, generate_enum,
    owner_model_id, enum_class_name, enum_storage, status
)
SELECT
    dictionary_data.id,
    TIMESTAMP '2026-08-20 10:00:00',
    TIMESTAMP '2026-08-20 10:00:00',
    dictionary_data.dictionary_code,
    dictionary_data.name,
    dictionary_data.generate_enum,
    model.id,
    NULL,
    dictionary_data.enum_storage,
    1
FROM dictionary_data
JOIN lowcode_model model ON model.model_code = dictionary_data.owner_model_code
ON CONFLICT (dictionary_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    name = EXCLUDED.name,
    generate_enum = EXCLUDED.generate_enum,
    owner_model_id = EXCLUDED.owner_model_id,
    enum_class_name = EXCLUDED.enum_class_name,
    enum_storage = EXCLUDED.enum_storage,
    status = EXCLUDED.status;

WITH item_data(order_no, value, label) AS (
    VALUES
        (10, 'day', '日'),
        (20, 'week', '周'),
        (30, 'month', '月'),
        (40, 'quarter', '季度'),
        (50, 'year', '年度')
), numbered AS (
    SELECT
        -2026082010100 - row_number() OVER (ORDER BY item_data.order_no) AS id,
        item_data.*
    FROM item_data
)
INSERT INTO lowcode_dictionary_item (
    id, create_time, update_time, dictionary_id, order_no, value, label, enum_name, status
)
SELECT
    numbered.id,
    TIMESTAMP '2026-08-20 10:00:00',
    TIMESTAMP '2026-08-20 10:00:00',
    dictionary.id,
    numbered.order_no,
    numbered.value,
    numbered.label,
    NULL,
    1
FROM numbered
JOIN lowcode_dictionary dictionary
    ON dictionary.dictionary_code = 'iot_patrol_plan_cycle_type'
ON CONFLICT (dictionary_id, value) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    enum_name = EXCLUDED.enum_name,
    status = EXCLUDED.status;

UPDATE lowcode_field field
SET label = '计划周期',
    form_control = 'select',
    dict_code = 'iot_patrol_plan_cycle_type',
    remark = '巡检计划执行周期，可选日、周、月、季度或年度。',
    update_time = TIMESTAMP '2026-08-20 10:00:00'
FROM lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotPatrolPlan'
  AND field.field_code = 'cycleType';
