INSERT INTO lowcode_constant_group (
    id, create_time, update_time, group_code, feature_package_name,
    target_module, object_name, description, status
)
VALUES (
    -202608201223001, TIMESTAMP '2026-08-20 12:23:00', TIMESTAMP '2026-08-20 12:23:00',
    'smsConstants', 'site.addzero.biz.system.sms', ':lib:biz:system-sms',
    'SmsConstants', '短信管理功能使用的业务常量。', 1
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
        (10, 'SMS_CODE_EXPIRE_MINUTES', 'LONG', '5', '短信验证码有效分钟数。'),
        (20, 'SMS_CODE_SEND_INTERVAL_SECONDS', 'LONG', '60', '同一手机号发送验证码的最短间隔秒数。'),
        (30, 'SMS_CODE_DAILY_LIMIT', 'INT', '10', '同一手机号每天允许发送的验证码数量。'),
        (40, 'SMS_CODE_LENGTH', 'INT', '6', '短信验证码位数。'),
        (50, 'SMS_CODE_BOUND', 'INT', '1000000', '生成短信验证码时使用的随机数上界。'),
        (60, 'SMS_CODE_NOT_FOUND', 'INT', '1002014000', '短信验证码不存在时返回的业务错误码。'),
        (70, 'SMS_CODE_EXPIRED', 'INT', '1002014001', '短信验证码过期时返回的业务错误码。'),
        (80, 'SMS_CODE_USED', 'INT', '1002014002', '短信验证码已使用时返回的业务错误码。'),
        (90, 'SMS_CODE_DAILY_LIMIT_EXCEEDED', 'INT', '1002014004', '短信验证码超过每日发送限制时返回的业务错误码。'),
        (100, 'SMS_CODE_SEND_TOO_FAST', 'INT', '1002014005', '短信验证码发送过于频繁时返回的业务错误码。'),
        (110, 'ENABLED_STATUS', 'INT', '1', '已启用的短信渠道状态。'),
        (120, 'SMS_SEND_STATUS_SUCCESS', 'INT', '10', '短信发送成功状态。'),
        (130, 'SMS_RECEIVE_STATUS_INIT', 'INT', '0', '短信接收初始状态。'),
        (140, 'SMS_TEMPLATE_NOT_EXISTS', 'INT', '1002012000', '短信模板不存在时返回的业务错误码。')
), numbered AS (
    SELECT -202608201224000 - row_number() OVER (ORDER BY order_no) AS id, item_data.* FROM item_data
)
INSERT INTO lowcode_constant_item (
    id, create_time, update_time, constant_group_id, order_no,
    constant_name, value_type, constant_value, description, status
)
SELECT numbered.id, TIMESTAMP '2026-08-20 12:23:00', TIMESTAMP '2026-08-20 12:23:00',
       constant_group.id, numbered.order_no, numbered.constant_name, numbered.value_type,
       numbered.constant_value, numbered.description, 1
FROM numbered
INNER JOIN lowcode_constant_group constant_group ON constant_group.group_code = 'smsConstants'
ON CONFLICT (constant_group_id, constant_name) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    value_type = EXCLUDED.value_type,
    constant_value = EXCLUDED.constant_value,
    description = EXCLUDED.description,
    status = EXCLUDED.status;
