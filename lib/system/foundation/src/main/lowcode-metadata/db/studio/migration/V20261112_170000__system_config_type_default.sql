-- 参数配置的「参数类型」由元数据提供默认值：新建配置默认「自定义」(2)。
-- 前端表单不提交该字段时由生成实体的 Jimmer @Default("2") 补齐；
-- 低代码运行时校验也据此不再把它判为「缺失的必填字段」。
UPDATE ${studioSchema}.lowcode_field field
SET default_value = '2',
    update_time = TIMESTAMP '2026-11-12 17:00:00'
FROM ${studioSchema}.lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'systemConfig'
  AND field.field_code = 'type'
  AND field.default_value IS DISTINCT FROM '2';
