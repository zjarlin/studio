INSERT INTO lowcode_constant_group (
    id, create_time, update_time, group_code, feature_package_name,
    target_module, object_name, description, status
)
VALUES (
    -202608201221001, TIMESTAMP '2026-08-20 12:21:00', TIMESTAMP '2026-08-20 12:21:00',
    'loggerConstants', 'site.addzero.biz.system.logger', ':lib:biz:system-logger',
    'LoggerConstants', '系统日志功能使用的业务常量。', 1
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
        (10, 'LOGIN_RESULT_DICT_TYPE', 'STRING', 'system_login_result', '登录结果字典编码。'),
        (20, 'INITIAL_PROCESS_STATUS', 'INT', '0', 'API 错误日志的初始处理状态。'),
        (30, 'API_ERROR_LOG_NOT_FOUND', 'INT', '1001002000', 'API 错误日志不存在时返回的业务错误码。'),
        (40, 'API_ERROR_LOG_PROCESSED', 'INT', '1001002001', 'API 错误日志已处理时返回的业务错误码。')
), numbered AS (
    SELECT -202608201222000 - row_number() OVER (ORDER BY order_no) AS id, item_data.* FROM item_data
)
INSERT INTO lowcode_constant_item (
    id, create_time, update_time, constant_group_id, order_no,
    constant_name, value_type, constant_value, description, status
)
SELECT numbered.id, TIMESTAMP '2026-08-20 12:21:00', TIMESTAMP '2026-08-20 12:21:00',
       constant_group.id, numbered.order_no, numbered.constant_name, numbered.value_type,
       numbered.constant_value, numbered.description, 1
FROM numbered
INNER JOIN lowcode_constant_group constant_group ON constant_group.group_code = 'loggerConstants'
ON CONFLICT (constant_group_id, constant_name) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    value_type = EXCLUDED.value_type,
    constant_value = EXCLUDED.constant_value,
    description = EXCLUDED.description,
    status = EXCLUDED.status;
