INSERT INTO lowcode_constant_group (
    id, create_time, update_time, group_code, feature_package_name,
    target_module, object_name, description, status
)
VALUES (
    -202608201225001, TIMESTAMP '2026-08-20 12:25:00', TIMESTAMP '2026-08-20 12:25:00',
    'foundationConstants', 'site.addzero.biz.system', ':lib:biz:system-foundation',
    'FoundationConstants', '系统基础数据功能使用的业务常量。', 1
)
ON CONFLICT (group_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    feature_package_name = EXCLUDED.feature_package_name,
    target_module = EXCLUDED.target_module,
    object_name = EXCLUDED.object_name,
    description = EXCLUDED.description,
    status = EXCLUDED.status;

WITH item_data(order_no, constant_name, value_type, constant_value, description) AS (
    VALUES
        (10, 'ENABLED_STATUS', 'INT', '1', '已启用的基础数据状态。'),
        (20, 'COMMON_STATUS_DICTIONARY_CODE', 'STRING', 'common_status', '通用状态字典编码。'),
        (30, 'DEFAULT_ENUM_OUTPUT_MODE', 'STRING', 'source', '字典枚举默认源码输出模式。'),
        (40, 'DEFAULT_ENUM_OUTPUT_PACKAGE', 'STRING', 'site.addzero.generated', '字典枚举默认输出包名。')
), numbered AS (
    SELECT -202608201226000 - row_number() OVER (ORDER BY order_no) AS id, item_data.* FROM item_data
)
INSERT INTO lowcode_constant_item (
    id, create_time, update_time, constant_group_id, order_no,
    constant_name, value_type, constant_value, description, status
)
SELECT numbered.id, TIMESTAMP '2026-08-20 12:25:00', TIMESTAMP '2026-08-20 12:25:00',
       constant_group.id, numbered.order_no, numbered.constant_name, numbered.value_type,
       numbered.constant_value, numbered.description, 1
FROM numbered
INNER JOIN lowcode_constant_group constant_group ON constant_group.group_code = 'foundationConstants'
ON CONFLICT (constant_group_id, constant_name) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    value_type = EXCLUDED.value_type,
    constant_value = EXCLUDED.constant_value,
    description = EXCLUDED.description,
    status = EXCLUDED.status;
