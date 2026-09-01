INSERT INTO lowcode_constant_group (
    id, create_time, update_time, group_code, feature_package_name,
    target_module, object_name, description, status
)
VALUES (
    -202608201222001, TIMESTAMP '2026-08-20 12:22:00', TIMESTAMP '2026-08-20 12:22:00',
    'mailConstants', 'site.addzero.biz.system.mail', ':lib:biz:system-mail',
    'MailConstants', '邮件管理功能使用的业务常量。', 1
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
        (10, 'ENABLED_STATUS', 'INT', '1', '已启用的邮件账号状态。'),
        (20, 'ADMIN_USER_TYPE', 'INT', '1', '邮件发送日志使用的管理员用户类型。'),
        (30, 'MAIL_SEND_SUCCESS', 'INT', '10', '邮件发送成功状态。'),
        (40, 'COMMON_BUSINESS_ERROR', 'INT', '1002000999', '邮件管理通用业务错误码。'),
        (50, 'MAIL_TEMPLATE_NOT_FOUND', 'INT', '1002000999', '邮件模板不存在时返回的业务错误码。')
), numbered AS (
    SELECT -202608201223000 - row_number() OVER (ORDER BY order_no) AS id, item_data.* FROM item_data
)
INSERT INTO lowcode_constant_item (
    id, create_time, update_time, constant_group_id, order_no,
    constant_name, value_type, constant_value, description, status
)
SELECT numbered.id, TIMESTAMP '2026-08-20 12:22:00', TIMESTAMP '2026-08-20 12:22:00',
       constant_group.id, numbered.order_no, numbered.constant_name, numbered.value_type,
       numbered.constant_value, numbered.description, 1
FROM numbered
INNER JOIN lowcode_constant_group constant_group ON constant_group.group_code = 'mailConstants'
ON CONFLICT (constant_group_id, constant_name) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    value_type = EXCLUDED.value_type,
    constant_value = EXCLUDED.constant_value,
    description = EXCLUDED.description,
    status = EXCLUDED.status;
