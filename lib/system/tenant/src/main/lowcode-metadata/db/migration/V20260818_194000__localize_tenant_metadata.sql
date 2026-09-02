WITH model_text(name, remark, description) AS (
    VALUES (
        '租户',
        '由版本化元数据生成租户实体与后台 CRUD 接口。',
        E'租户实体。\n\n用于多租户系统中标识和管理不同租户的基本信息、联系方式、状态和配额。'
    )
)
UPDATE lowcode_model model
SET name = model_text.name,
    remark = model_text.remark,
    route_config = jsonb_set(
        COALESCE(model.route_config, '{}'::jsonb),
        '{description}',
        to_jsonb(model_text.description),
        true
    ),
    update_time = TIMESTAMP '2026-08-18 19:40:00',
    version = model.version + 1
FROM model_text
WHERE model.model_code = 'tenant'
  AND (
      model.name IS DISTINCT FROM model_text.name
      OR model.remark IS DISTINCT FROM model_text.remark
      OR model.route_config ->> 'description' IS DISTINCT FROM model_text.description
  );

WITH field_text(field_code, label, remark) AS (
    VALUES
      ('accountCount', '账号数量上限', '租户可创建的账号数量上限，为空表示不限制账号数量。'),
      ('contactMobile', '联系人手机号', '联系人手机号。'),
      ('contactName', '联系人姓名', '联系人姓名。'),
      ('expireTime', '租户过期时间', '租户服务的到期时间，为空表示永久有效。'),
      ('name', '租户名称', '租户名称。'),
      ('status', '租户状态', '租户状态。'),
      ('websites', '绑定网站域名', '租户绑定的网站域名列表。')
)
UPDATE lowcode_field field
SET label = field_text.label,
    remark = field_text.remark,
    update_time = TIMESTAMP '2026-08-18 19:40:00'
FROM lowcode_model model, field_text
WHERE field.model_id = model.id
  AND model.model_code = 'tenant'
  AND field.field_code = field_text.field_code
  AND (
      field.label IS DISTINCT FROM field_text.label
      OR field.remark IS DISTINCT FROM field_text.remark
  );

WITH query_text(query_code, label) AS (
    VALUES
      ('accountCount', '账号数量上限'),
      ('contactMobile', '联系人手机号'),
      ('contactName', '联系人姓名'),
      ('contactUserId', '联系人用户编号'),
      ('expireTime', '租户过期时间'),
      ('name', '租户名称'),
      ('status', '租户状态'),
      ('tenantPackageId', '租户套餐编号')
)
UPDATE lowcode_query query
SET label = query_text.label,
    update_time = TIMESTAMP '2026-08-18 19:40:00'
FROM lowcode_model model, query_text
WHERE query.model_id = model.id
  AND model.model_code = 'tenant'
  AND query.query_code = query_text.query_code
  AND query.label IS DISTINCT FROM query_text.label;
