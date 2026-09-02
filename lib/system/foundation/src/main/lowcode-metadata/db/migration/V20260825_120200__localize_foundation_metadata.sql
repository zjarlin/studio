WITH model_text(model_code, name) AS (
    VALUES
      ('dictData', '字典数据'),
      ('dictType', '字典类型'),
      ('systemConfig', '系统配置')
)
UPDATE lowcode_model model
SET name = model_text.name,
    update_time = TIMESTAMP '2026-08-25 12:02:00',
    version = model.version + 1
FROM model_text
WHERE model.model_code = model_text.model_code
  AND model.name IS DISTINCT FROM model_text.name;

WITH field_text(model_code, field_code, label) AS (
    VALUES
      ('dictData', 'colorType', '颜色类型'),
      ('dictData', 'cssClass', 'CSS 类名'),
      ('dictData', 'deleted', '逻辑删除标识'),
      ('dictData', 'dictType', '字典类型编码'),
      ('dictData', 'label', '字典标签'),
      ('dictData', 'remark', '备注'),
      ('dictData', 'sort', '显示顺序'),
      ('dictData', 'status', '状态'),
      ('dictData', 'value', '字典值'),
      ('dictType', 'deleted', '逻辑删除标识'),
      ('dictType', 'enumOutputMode', '枚举输出模式'),
      ('dictType', 'enumOutputPackage', '枚举输出包名'),
      ('dictType', 'enumTargetModule', '枚举目标模块'),
      ('dictType', 'name', '字典名称'),
      ('dictType', 'ownerPackage', '归属包名'),
      ('dictType', 'remark', '备注'),
      ('dictType', 'status', '状态'),
      ('dictType', 'type', '字典类型编码'),
      ('systemConfig', 'category', '配置分类'),
      ('systemConfig', 'key', '配置键'),
      ('systemConfig', 'name', '配置名称'),
      ('systemConfig', 'remark', '备注'),
      ('systemConfig', 'type', '配置类型'),
      ('systemConfig', 'value', '配置值'),
      ('systemConfig', 'visible', '是否可见')
)
UPDATE lowcode_field field
SET label = field_text.label,
    update_time = TIMESTAMP '2026-08-25 12:02:00'
FROM lowcode_model model, field_text
WHERE field.model_id = model.id
  AND model.model_code = field_text.model_code
  AND field.field_code = field_text.field_code
  AND field.label IS DISTINCT FROM field_text.label;

UPDATE lowcode_query query
SET label = field.label,
    update_time = TIMESTAMP '2026-08-25 12:02:00'
FROM lowcode_model model, lowcode_field field
WHERE query.model_id = model.id
  AND field.model_id = model.id
  AND query.query_code = field.field_code
  AND model.model_code = 'systemConfig'
  AND query.label IS DISTINCT FROM field.label;
