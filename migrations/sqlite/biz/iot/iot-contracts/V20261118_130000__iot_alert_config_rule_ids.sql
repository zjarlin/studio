-- 告警配置的「关联规则」在菜单收敛后指向规则引擎规则（iot_rule_definition）。
-- SQLite 与 PostgreSQL 保持同一业务效果：告警配置表直接保存规则编号列表，
-- 历史编号从旧关联表回填；旧表及其数据保留，不做删除。
ALTER TABLE iot_alert_config ADD COLUMN scene_rule_ids TEXT NOT NULL DEFAULT '[]';

UPDATE iot_alert_config
SET scene_rule_ids = (
    SELECT json_group_array(link.scene_rule_id)
    FROM iot_alert_config_scene_rule link
    WHERE link.alert_config_id = iot_alert_config.id
)
WHERE json_array_length(scene_rule_ids) = 0
  AND EXISTS (
      SELECT 1
      FROM iot_alert_config_scene_rule link
      WHERE link.alert_config_id = iot_alert_config.id
  );
