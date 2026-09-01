INSERT INTO lowcode_constant_group (
    id, create_time, update_time, group_code, feature_package_name,
    target_module, object_name, description, status
)
VALUES (
    -202608201226001, TIMESTAMP '2026-08-20 12:26:00', TIMESTAMP '2026-08-20 12:26:00',
    'oauth2Constants', 'site.addzero.biz.system.oauth2', ':lib:biz:system-oauth2',
    'OAuth2Constants', 'OAuth2 授权功能使用的协议与业务常量。', 1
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
        (10, 'RESPONSE_TYPE_CODE', 'STRING', 'code', '授权码响应类型。'),
        (20, 'RESPONSE_TYPE_TOKEN', 'STRING', 'token', '访问令牌响应类型。'),
        (30, 'GRANT_AUTHORIZATION_CODE', 'STRING', 'authorization_code', '授权码许可类型。'),
        (40, 'GRANT_PASSWORD', 'STRING', 'password', '密码许可类型。'),
        (50, 'GRANT_CLIENT_CREDENTIALS', 'STRING', 'client_credentials', '客户端凭证许可类型。'),
        (60, 'GRANT_REFRESH_TOKEN', 'STRING', 'refresh_token', '刷新令牌许可类型。'),
        (70, 'GRANT_IMPLICIT', 'STRING', 'implicit', '隐式许可类型。'),
        (80, 'TOKEN_TYPE_BEARER', 'STRING', 'bearer', 'Bearer 访问令牌类型。'),
        (90, 'ADMIN_USER_TYPE', 'INT', '2', 'OAuth2 管理员用户类型。'),
        (100, 'ENABLED_USER_STATUS', 'INT', '1', '已启用的 OAuth2 用户状态。'),
        (110, 'DISABLED_CLIENT_STATUS', 'INT', '0', '已禁用的 OAuth2 客户端状态。'),
        (120, 'AUTHORIZATION_CODE_TIMEOUT_SECONDS', 'LONG', '300', '授权码有效秒数。'),
        (130, 'APPROVAL_TIMEOUT_SECONDS', 'LONG', '2592000', '用户授权批准有效秒数。'),
        (140, 'USER_INFO_NICKNAME', 'STRING', 'nickname', '用户信息中的昵称字段名。'),
        (150, 'USER_INFO_DEPARTMENT_ID', 'STRING', 'deptId', '用户信息中的部门编号字段名。'),
        (160, 'AUTH_LOGIN_BAD_CREDENTIALS', 'INT', '1002000000', '登录凭据错误时返回的业务错误码。'),
        (170, 'AUTH_LOGIN_USER_DISABLED', 'INT', '1002000001', '登录用户被禁用时返回的业务错误码。'),
        (180, 'OAUTH2_CLIENT_NOT_EXISTS', 'INT', '1002020000', 'OAuth2 客户端不存在时返回的业务错误码。'),
        (190, 'OAUTH2_CLIENT_DISABLED', 'INT', '1002020002', 'OAuth2 客户端被禁用时返回的业务错误码。'),
        (200, 'OAUTH2_GRANT_TYPE_UNSUPPORTED', 'INT', '1002020003', 'OAuth2 许可类型不支持时返回的业务错误码。'),
        (210, 'OAUTH2_SCOPE_EXCEEDED', 'INT', '1002020004', 'OAuth2 授权范围越界时返回的业务错误码。'),
        (220, 'OAUTH2_REDIRECT_URI_INVALID', 'INT', '1002020005', 'OAuth2 回调地址无效时返回的业务错误码。'),
        (230, 'OAUTH2_CLIENT_SECRET_INVALID', 'INT', '1002020006', 'OAuth2 客户端密钥无效时返回的业务错误码。'),
        (240, 'OAUTH2_GRANT_CLIENT_ID_MISMATCH', 'INT', '1002021000', 'OAuth2 授权客户端不匹配时返回的业务错误码。'),
        (250, 'OAUTH2_GRANT_REDIRECT_URI_MISMATCH', 'INT', '1002021001', 'OAuth2 授权回调地址不匹配时返回的业务错误码。'),
        (260, 'OAUTH2_GRANT_STATE_MISMATCH', 'INT', '1002021002', 'OAuth2 授权状态不匹配时返回的业务错误码。'),
        (270, 'OAUTH2_CODE_NOT_EXISTS', 'INT', '1002022000', 'OAuth2 授权码不存在时返回的业务错误码。'),
        (280, 'OAUTH2_CODE_EXPIRED', 'INT', '1002022001', 'OAuth2 授权码过期时返回的业务错误码。'),
        (290, 'OAUTH2_BEARER_AUTH_PROVIDER', 'STRING', 'oauth2-bearer', 'OAuth2 Bearer 认证提供端编码。'),
        (300, 'OAUTH2_SCOPE_USER_READ', 'STRING', 'user.read', '读取用户信息的 OAuth2 授权范围。'),
        (310, 'OAUTH2_SCOPE_USER_WRITE', 'STRING', 'user.write', '修改用户信息的 OAuth2 授权范围。'),
        (320, 'MOBILE_LENGTH', 'INT', '11', 'OAuth2 用户手机号长度。'),
        (330, 'MAX_EMAIL_LENGTH', 'INT', '50', 'OAuth2 用户邮箱最大字符数。'),
        (340, 'USER_MOBILE_EXISTS', 'INT', '1002003001', '用户手机号已存在时返回的业务错误码。'),
        (350, 'USER_EMAIL_EXISTS', 'INT', '1002003002', '用户邮箱已存在时返回的业务错误码。'),
        (360, 'USER_NOT_EXISTS', 'INT', '1002003003', '用户不存在时返回的业务错误码。')
), numbered AS (
    SELECT -202608201227000 - row_number() OVER (ORDER BY order_no) AS id, item_data.* FROM item_data
)
INSERT INTO lowcode_constant_item (
    id, create_time, update_time, constant_group_id, order_no,
    constant_name, value_type, constant_value, description, status
)
SELECT numbered.id, TIMESTAMP '2026-08-20 12:26:00', TIMESTAMP '2026-08-20 12:26:00',
       constant_group.id, numbered.order_no, numbered.constant_name, numbered.value_type,
       numbered.constant_value, numbered.description, 1
FROM numbered
INNER JOIN lowcode_constant_group constant_group ON constant_group.group_code = 'oauth2Constants'
ON CONFLICT (constant_group_id, constant_name) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    value_type = EXCLUDED.value_type,
    constant_value = EXCLUDED.constant_value,
    description = EXCLUDED.description,
    status = EXCLUDED.status;
