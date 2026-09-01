INSERT INTO lowcode_constant_group (
    id, create_time, update_time, group_code, feature_package_name,
    target_module, object_name, description, status
)
VALUES (
    -202608201227001, TIMESTAMP '2026-08-20 12:27:00', TIMESTAMP '2026-08-20 12:27:00',
    'userConstants', 'site.addzero.biz.system.user', ':lib:biz:system-user',
    'UserConstants', '用户权限功能使用的业务常量。', 1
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
        (10, 'ENABLED_STATUS', 'INT', '1', '已启用的用户、角色或菜单状态。'),
        (20, 'ADMIN_USER_TYPE', 'INT', '2', '系统管理员用户类型。'),
        (30, 'MIN_PASSWORD_LENGTH', 'INT', '4', '用户密码最小字符数。'),
        (40, 'MAX_PASSWORD_LENGTH', 'INT', '16', '用户密码最大字符数。'),
        (50, 'MAX_NICKNAME_LENGTH', 'INT', '30', '用户昵称最大字符数。'),
        (60, 'SUPER_ADMIN_ROLE', 'STRING', 'super_admin', '平台超级管理员角色编码。'),
        (70, 'WILDCARD_PERMISSION', 'STRING', '*:*', '当前通配权限编码。'),
        (80, 'LEGACY_ALL_PERMISSION', 'STRING', '*:*:*', '兼容旧数据的通配权限编码。'),
        (90, 'MENU_TYPE_BUTTON', 'INT', '3', '按钮类型菜单值。'),
        (100, 'PROTECTED_ADMIN_USERNAME', 'STRING', 'admin', '禁止删除的内置管理员账号。'),
        (110, 'REGISTER_ENABLED_CONFIG_KEY', 'STRING', 'system.user.register-enabled', '用户注册开关配置键。'),
        (120, 'USER_INITIAL_PASSWORD_KEY', 'STRING', 'system.user.init-password', '用户初始密码配置键。'),
        (130, 'USER_SEX_DICT', 'STRING', 'system_user_sex', '用户性别字典编码。'),
        (140, 'COMMON_STATUS_DICT', 'STRING', 'common_status', '通用状态字典编码。'),
        (150, 'AUTH_LOGIN_USER_DISABLED', 'INT', '1002000001', '登录用户被禁用时返回的业务错误码。'),
        (160, 'AUTH_MOBILE_NOT_EXISTS', 'INT', '1002000007', '认证手机号不存在时返回的业务错误码。'),
        (170, 'USER_USERNAME_EXISTS', 'INT', '1002003000', '用户账号已存在时返回的业务错误码。'),
        (180, 'USER_MOBILE_EXISTS', 'INT', '1002003001', '用户手机号已存在时返回的业务错误码。'),
        (190, 'USER_EMAIL_EXISTS', 'INT', '1002003002', '用户邮箱已存在时返回的业务错误码。'),
        (200, 'USER_NOT_EXISTS', 'INT', '1002003003', '用户不存在时返回的业务错误码。'),
        (210, 'USER_IMPORT_LIST_IS_EMPTY', 'INT', '1002003004', '用户导入列表为空时返回的业务错误码。'),
        (220, 'USER_PASSWORD_FAILED', 'INT', '1002003005', '用户密码校验失败时返回的业务错误码。'),
        (230, 'USER_IMPORT_INIT_PASSWORD', 'INT', '1002003009', '用户导入初始密码缺失时返回的业务错误码。'),
        (240, 'USER_MOBILE_NOT_EXISTS', 'INT', '1002003010', '用户手机号不存在时返回的业务错误码。'),
        (250, 'USER_REGISTER_DISABLED', 'INT', '1002003011', '用户注册关闭时返回的业务错误码。'),
        (260, 'ROLE_NOT_EXISTS', 'INT', '1002002000', '角色不存在时返回的业务错误码。'),
        (270, 'ROLE_HAS_MENU', 'INT', '1002002003', '角色仍关联菜单时返回的业务错误码。'),
        (280, 'ROLE_HAS_USER', 'INT', '1002002004', '角色仍关联用户时返回的业务错误码。'),
        (290, 'ROLE_SUPER_ADMIN_CANNOT_UPDATE', 'INT', '1002002005', '修改超级管理员角色时返回的业务错误码。'),
        (300, 'ROLE_SUPER_ADMIN_CANNOT_DELETE', 'INT', '1002002006', '删除超级管理员角色时返回的业务错误码。'),
        (310, 'USERNAME_TITLE', 'STRING', '账号', '用户导入导出账号列标题。'),
        (320, 'REALNAME_TITLE', 'STRING', '姓名', '用户导入导出姓名列标题。'),
        (330, 'MOBILE_TITLE', 'STRING', '联系方式', '用户导入导出联系方式列标题。'),
        (340, 'SEX_TITLE', 'STRING', '性别', '用户导入导出性别列标题。'),
        (350, 'ID_CARD_TITLE', 'STRING', '身份证号', '用户导入导出身份证号列标题。'),
        (360, 'WORK_NO_TITLE', 'STRING', '工号', '用户导入导出工号列标题。'),
        (370, 'ENTRY_DATE_TITLE', 'STRING', '入职日期', '用户导入导出入职日期列标题。'),
        (380, 'NATION_TITLE', 'STRING', '民族', '用户导入导出民族列标题。'),
        (390, 'NATIVE_PLACE_TITLE', 'STRING', '籍贯', '用户导入导出籍贯列标题。'),
        (400, 'DETAIL_ADDRESS_TITLE', 'STRING', '详细地址', '用户导入导出详细地址列标题。'),
        (410, 'STATUS_TITLE', 'STRING', '启用状态', '用户导入导出状态列标题。'),
        (420, 'DEPARTMENT_TITLE', 'STRING', '所属部门', '用户导入导出部门列标题。'),
        (430, 'ROLE_TITLE', 'STRING', '人员角色', '用户导入导出角色列标题。')
), numbered AS (
    SELECT -202608201228000 - row_number() OVER (ORDER BY order_no) AS id, item_data.* FROM item_data
)
INSERT INTO lowcode_constant_item (
    id, create_time, update_time, constant_group_id, order_no,
    constant_name, value_type, constant_value, description, status
)
SELECT numbered.id, TIMESTAMP '2026-08-20 12:27:00', TIMESTAMP '2026-08-20 12:27:00',
       constant_group.id, numbered.order_no, numbered.constant_name, numbered.value_type,
       numbered.constant_value, numbered.description, 1
FROM numbered
INNER JOIN lowcode_constant_group constant_group ON constant_group.group_code = 'userConstants'
ON CONFLICT (constant_group_id, constant_name) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    value_type = EXCLUDED.value_type,
    constant_value = EXCLUDED.constant_value,
    description = EXCLUDED.description,
    status = EXCLUDED.status;
