INSERT INTO lowcode_constant_group (
    id, create_time, update_time, group_code, feature_package_name,
    target_module, object_name, description, status
)
VALUES (
    -202608201224001, TIMESTAMP '2026-08-20 12:24:00', TIMESTAMP '2026-08-20 12:24:00',
    'tenantConstants', 'site.addzero.biz.system.tenant', ':lib:biz:system-tenant',
    'TenantConstants', '租户管理功能使用的业务常量。', 1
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
        (10, 'ENABLED_STATUS', 'INT', '1', '已启用的租户状态。'),
        (20, 'MAX_MATCH_COUNT', 'INT', '2', '租户站点解析允许返回的最大匹配数量。'),
        (30, 'MAX_WEBSITE_LENGTH', 'INT', '512', '租户站点地址允许的最大字符数。'),
        (40, 'TENANT_SITE_CONFLICT', 'INT', '409', '租户站点匹配冲突时返回的业务状态码。'),
        (50, 'FORBIDDEN_WEBSITE_CHARACTERS', 'STRING', '/?#', '租户站点标识不允许包含的字符。')
), numbered AS (
    SELECT -202608201225000 - row_number() OVER (ORDER BY order_no) AS id, item_data.* FROM item_data
)
INSERT INTO lowcode_constant_item (
    id, create_time, update_time, constant_group_id, order_no,
    constant_name, value_type, constant_value, description, status
)
SELECT numbered.id, TIMESTAMP '2026-08-20 12:24:00', TIMESTAMP '2026-08-20 12:24:00',
       constant_group.id, numbered.order_no, numbered.constant_name, numbered.value_type,
       numbered.constant_value, numbered.description, 1
FROM numbered
INNER JOIN lowcode_constant_group constant_group ON constant_group.group_code = 'tenantConstants'
ON CONFLICT (constant_group_id, constant_name) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    value_type = EXCLUDED.value_type,
    constant_value = EXCLUDED.constant_value,
    description = EXCLUDED.description,
    status = EXCLUDED.status;
