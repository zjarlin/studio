-- 用户权限模块拥有的数据范围和菜单类型字典。
WITH dictionary_types(name, type, remark, owner_package) AS (
    VALUES
        ('数据权限范围', 'system_data_scope', '角色可访问的数据范围。', 'site.addzero.biz.system.user'),
        ('菜单类型', 'system_menu_type', '目录、菜单和按钮的类型。', 'site.addzero.biz.system.user')
),
id_base AS (
    SELECT COALESCE(MAX(id), 0) AS value
    FROM system_dict_type
),
numbered AS (
    SELECT
        dictionary_types.*,
        row_number() OVER (ORDER BY dictionary_types.type) AS offset
    FROM dictionary_types
)
INSERT INTO system_dict_type (
    id,
    create_time,
    update_time,
    name,
    type,
    status,
    deleted,
    remark,
    owner_package
)
SELECT
    id_base.value + numbered.offset,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    numbered.name,
    numbered.type,
    1,
    0,
    numbered.remark,
    numbered.owner_package
FROM numbered
CROSS JOIN id_base
ON CONFLICT (type) DO UPDATE SET
    name = EXCLUDED.name,
    update_time = CURRENT_TIMESTAMP,
    status = 1,
    deleted = 0,
    remark = EXCLUDED.remark,
    owner_package = EXCLUDED.owner_package;
