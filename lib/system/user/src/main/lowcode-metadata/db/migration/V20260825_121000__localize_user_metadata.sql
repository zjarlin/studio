WITH model_text(model_code, name) AS (
    VALUES
      ('systemDept', '部门'),
      ('systemMenu', '菜单'),
      ('systemRole', '角色'),
      ('systemUser', '用户')
)
UPDATE lowcode_model model
SET name = model_text.name,
    update_time = TIMESTAMP '2026-08-25 12:10:00',
    version = model.version + 1
FROM model_text
WHERE model.model_code = model_text.model_code
  AND model.name IS DISTINCT FROM model_text.name;

WITH field_text(model_code, field_code, label) AS (
    VALUES
      ('systemMenu', 'alwaysShow', '始终显示'),
      ('systemMenu', 'component', '前端组件路径'),
      ('systemMenu', 'componentName', '组件名称'),
      ('systemMenu', 'icon', '菜单图标'),
      ('systemMenu', 'keepAlive', '是否缓存'),
      ('systemMenu', 'name', '菜单名称'),
      ('systemMenu', 'path', '路由路径'),
      ('systemMenu', 'permission', '权限标识'),
      ('systemMenu', 'sort', '显示顺序'),
      ('systemMenu', 'status', '菜单状态'),
      ('systemMenu', 'type', '菜单类型'),
      ('systemMenu', 'visible', '是否可见'),
      ('systemUser', 'avatar', '用户头像'),
      ('systemUser', 'detailAddress', '详细地址'),
      ('systemUser', 'email', '电子邮箱'),
      ('systemUser', 'entryDate', '入职日期'),
      ('systemUser', 'idCard', '身份证号'),
      ('systemUser', 'loginDate', '最后登录时间'),
      ('systemUser', 'loginIp', '最后登录 IP'),
      ('systemUser', 'mobile', '手机号'),
      ('systemUser', 'nation', '民族'),
      ('systemUser', 'nativePlace', '籍贯'),
      ('systemUser', 'nickname', '用户昵称'),
      ('systemUser', 'password', '密码'),
      ('systemUser', 'realname', '真实姓名'),
      ('systemUser', 'remark', '备注'),
      ('systemUser', 'sex', '性别'),
      ('systemUser', 'status', '用户状态'),
      ('systemUser', 'tenantId', '租户编号'),
      ('systemUser', 'userType', '用户类型'),
      ('systemUser', 'username', '用户账号'),
      ('systemUser', 'workNo', '工号')
)
UPDATE lowcode_field field
SET label = field_text.label,
    update_time = TIMESTAMP '2026-08-25 12:10:00'
FROM lowcode_model model, field_text
WHERE field.model_id = model.id
  AND model.model_code = field_text.model_code
  AND field.field_code = field_text.field_code
  AND field.label IS DISTINCT FROM field_text.label;

UPDATE lowcode_query query
SET label = field.label,
    update_time = TIMESTAMP '2026-08-25 12:10:00'
FROM lowcode_model model, lowcode_field field
WHERE query.model_id = model.id
  AND field.model_id = model.id
  AND query.query_code = field.field_code
  AND model.model_code IN ('systemMenu', 'systemUser')
  AND query.label IS DISTINCT FROM field.label;

WITH query_text(model_code, query_code, label) AS (
    VALUES
      ('systemMenu', 'parentId', '上级菜单编号'),
      ('systemUser', 'currentAreaId', '当前地区编号')
)
UPDATE lowcode_query query
SET label = query_text.label,
    update_time = TIMESTAMP '2026-08-25 12:10:00'
FROM lowcode_model model, query_text
WHERE query.model_id = model.id
  AND model.model_code = query_text.model_code
  AND query.query_code = query_text.query_code
  AND query.label IS DISTINCT FROM query_text.label;

WITH relation_text(model_code, relation_code, label) AS (
    VALUES
      ('systemDept', 'parent', '上级部门'),
      ('systemDept', 'children', '下级部门'),
      ('systemDept', 'personInCharge', '部门负责人'),
      ('systemMenu', 'parent', '上级菜单'),
      ('systemMenu', 'children', '下级菜单'),
      ('systemRole', 'menus', '角色菜单'),
      ('systemUser', 'depts', '所属部门'),
      ('systemUser', 'currentArea', '当前地区'),
      ('systemUser', 'roles', '所属角色'),
      ('systemUser', 'posts', '所属岗位')
)
UPDATE lowcode_relation relation
SET label = relation_text.label,
    update_time = TIMESTAMP '2026-08-25 12:10:00'
FROM lowcode_model model, relation_text
WHERE relation.model_id = model.id
  AND model.model_code = relation_text.model_code
  AND relation.relation_code = relation_text.relation_code
  AND relation.label IS DISTINCT FROM relation_text.label;
