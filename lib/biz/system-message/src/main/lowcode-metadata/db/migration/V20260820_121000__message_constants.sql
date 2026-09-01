INSERT INTO lowcode_constant_group (
    id, create_time, update_time, group_code, feature_package_name,
    target_module, object_name, description, status
)
VALUES (
    -202608201210001,
    TIMESTAMP '2026-08-20 12:10:00',
    TIMESTAMP '2026-08-20 12:10:00',
    'messageConstants',
    'site.addzero.biz.system.message',
    ':lib:biz:system-message',
    'MessageConstants',
    '消息通知功能使用的业务常量。',
    1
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
        (10, 'ENABLED_STATUS', 'INT', '1', '已启用的系统用户状态。'),
        (20, 'ANNOUNCEMENT_TYPE', 'STRING', 'announcement', '通知公告中的公告消息类型。'),
        (30, 'DEFAULT_TENANT_ID', 'LONG', '0', '未指定租户时使用的平台租户编号。'),
        (40, 'NOTICE_NOT_FOUND_ERROR_CODE', 'INT', '1002000999', '通知公告不存在时返回的业务错误码。'),
        (50, 'USER_IMPORT_MESSAGE_TYPE', 'STRING', 'notice', '用户导入完成通知的消息类型。'),
        (60, 'ALL_MESSAGE_TYPE', 'STRING', 'all', '查询全部消息类型时使用的筛选值。'),
        (70, 'SUPER_ADMIN_ROLE_CODE', 'STRING', 'super_admin', '平台超级管理员角色编码。'),
        (80, 'COMMON_BUSINESS_ERROR_CODE', 'INT', '1002000999', '消息通知通用业务错误码。'),
        (90, 'INSPECTION_MESSAGE_TYPE', 'STRING', 'inspection', '巡检业务消息类型。'),
        (100, 'USER_MESSAGE_TYPE_DICTIONARY_CODE', 'STRING', 'system_user_message_type', '用户消息类型字典编码。')
), numbered AS (
    SELECT
        -202608201211000 - row_number() OVER (ORDER BY order_no) AS id,
        item_data.*
    FROM item_data
)
INSERT INTO lowcode_constant_item (
    id, create_time, update_time, constant_group_id, order_no,
    constant_name, value_type, constant_value, description, status
)
SELECT
    numbered.id,
    TIMESTAMP '2026-08-20 12:10:00',
    TIMESTAMP '2026-08-20 12:10:00',
    constant_group.id,
    numbered.order_no,
    numbered.constant_name,
    numbered.value_type,
    numbered.constant_value,
    numbered.description,
    1
FROM numbered
INNER JOIN lowcode_constant_group constant_group
    ON constant_group.group_code = 'messageConstants'
ON CONFLICT (constant_group_id, constant_name) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    value_type = EXCLUDED.value_type,
    constant_value = EXCLUDED.constant_value,
    description = EXCLUDED.description,
    status = EXCLUDED.status;
