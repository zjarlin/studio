-- 告警配置的「关联规则」在菜单收敛后指向规则引擎规则（iot_rule_definition）。
-- 旧版通过 iot_alert_config_scene_rule 关联 iot_scene_rule，而场景联动菜单已指向规则引擎页面，
-- iot_scene_rule 没有管理入口，下拉始终无数据。改为在告警配置表直接保存规则编号列表。
-- 历史编号从旧关联表回填；旧表及其数据保留，不做删除。
ALTER TABLE iot_alert_config
    ADD COLUMN IF NOT EXISTS scene_rule_ids JSONB NOT NULL DEFAULT '[]'::jsonb;

WITH legacy AS (
    SELECT alert_config_id, jsonb_agg(scene_rule_id ORDER BY scene_rule_id) AS rule_ids
    FROM iot_alert_config_scene_rule
    GROUP BY alert_config_id
)
UPDATE iot_alert_config config
SET scene_rule_ids = legacy.rule_ids
FROM legacy
WHERE config.id = legacy.alert_config_id
  AND jsonb_array_length(config.scene_rule_ids) = 0;
