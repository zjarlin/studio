-- 故障预警（prediction）退出 IoT：告警口径只保留「告警配置 / 告警记录 / 告警接收人」。
--
-- 背景：`powerFaultPrediction` 是电力行业故障预测的专用模型，与告警共用「故障」语义却各走
-- 一套接口与表；水处理业务没有这条产品线。源码侧的 iot-prediction 模块与前端页面已删除，
-- 这里把生成元数据一并退役，否则下一次物化会重新生成专用页面与接口
-- （与 V20261108_120000 退役阈值功能的做法一致）。
--
-- 只删生成元数据：历史业务表 `ai_power_fault_prediction` 与既有数据保持不动。
-- 模型 / DTO / 契约 / 字段 / 查询 / 关系都挂在 library_feature 上（V12 已建 ON DELETE
-- CASCADE），删掉 feature 一行即可级联清干净；prediction 没有自有字典。

-- 1. 其他模型指向本模型的关联。
DELETE FROM ${studioSchema}.lowcode_relation
WHERE target_model_id IN (
    SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'powerFaultPrediction'
);

-- 2. 已构建应用的 features 清单里还留着 prediction（V20260818_201000 与基线都写过）。
--    application_definition 是历史表、本仓库无建表语句，新环境可能已经不存在 → 先探表。
DO $retire_prediction_application$
BEGIN
    IF to_regclass('${studioSchema}.application_definition') IS NOT NULL THEN
        EXECUTE $update$
            UPDATE ${studioSchema}.application_definition application
            SET definition = jsonb_set(
                    application.definition,
                    '{features}',
                    (
                        SELECT COALESCE(
                                   jsonb_agg(feature.value ORDER BY feature.ordinality),
                                   '[]'::JSONB
                               )
                        FROM jsonb_array_elements(
                                 COALESCE(application.definition -> 'features', '[]'::JSONB)
                             ) WITH ORDINALITY AS feature(value, ordinality)
                        WHERE feature.value ->> 'packageName'
                              IS DISTINCT FROM 'site.addzero.biz.iot.prediction'
                    ),
                    true
                ),
                version = application.version + 1,
                update_time = CURRENT_TIMESTAMP
            WHERE application.definition -> 'features'
                  @> '[{"packageName":"site.addzero.biz.iot.prediction"}]'::JSONB
        $update$;
    END IF;
END;
$retire_prediction_application$;

-- 3. library_definition.spec.features 是旧库产物（V20260822_091000 整体重写过，含 prediction）；
--    当前基线是 schemaVersion 3、没有 features 键，但老环境可能仍残留 → 幂等剔除。
UPDATE ${studioSchema}.library_definition library
SET spec = jsonb_set(
        library.spec,
        '{features}',
        (
            SELECT COALESCE(jsonb_agg(feature.value ORDER BY feature.ordinality), '[]'::JSONB)
            FROM jsonb_array_elements(COALESCE(library.spec -> 'features', '[]'::JSONB))
                 WITH ORDINALITY AS feature(value, ordinality)
            WHERE feature.value ->> 'packageName'
                  IS DISTINCT FROM 'site.addzero.biz.iot.prediction'
        ),
        true
    )
FROM ${studioSchema}.lowcode_definition definition
WHERE definition.id = library.id
  AND definition.code = 'iot'
  AND library.spec -> 'features' @> '[{"packageName":"site.addzero.biz.iot.prediction"}]'::JSONB;

-- 4. 功能资源按元数据外键级联删除；prediction 没有子功能，单行即可。
DELETE FROM ${studioSchema}.library_feature
WHERE feature_code = 'prediction'
  AND library_id IN (
      SELECT id FROM ${studioSchema}.lowcode_definition
      WHERE code = 'iot' AND definition_type = 'LIBRARY'
  );

UPDATE ${studioSchema}.lowcode_definition
SET version = version + 1, update_time = CURRENT_TIMESTAMP
WHERE code = 'iot' AND definition_type = 'LIBRARY';
