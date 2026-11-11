-- iotPatrolPlan 早在基线里就有一条 `tenantId` 字段记录，V20261111_180000 又给它追加了
-- TENANT 基模型 ⇒ 生成实体时出现两个 tenantId（基模型声明的 + 字段表声明的），
-- Jimmer/KSP 直接报 "Illegal property ... it overrides BaseTenant.tenantId"。
--
-- 租户列由 TENANT 基模型统一提供（其他 14 个租户模型都没有这条字段记录），
-- 所以删掉字段表里的重复行；它原来还被配成列表/表单可见，正好一并从巡检计划里消失
-- （租户由顶栏切换决定，不应该让用户在表单里手填）。
--
-- 幂等：没有这条记录时什么也不做。
DELETE FROM ${studioSchema}.lowcode_query_condition
WHERE query_id IN (
    SELECT query.id
    FROM ${studioSchema}.lowcode_query query
    JOIN ${studioSchema}.lowcode_model model ON model.id = query.model_id
    WHERE model.model_code = 'iotPatrolPlan'
      AND query.query_code = 'tenantId'
);

DELETE FROM ${studioSchema}.lowcode_query
WHERE model_id = (SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotPatrolPlan')
  AND query_code = 'tenantId';

DELETE FROM ${studioSchema}.lowcode_field
WHERE model_id = (SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotPatrolPlan')
  AND field_code = 'tenantId';

UPDATE ${studioSchema}.lowcode_model
SET update_time = TIMESTAMP '2026-11-12 09:10:00',
    version = version + 1
WHERE model_code = 'iotPatrolPlan';
