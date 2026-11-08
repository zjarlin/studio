-- 只停用依赖退役行业输入的规则，不改写不可变版本，不删除历史数据。
CREATE TEMP TABLE retired_industry_rule (id BIGINT PRIMARY KEY);
INSERT INTO retired_industry_rule
WITH current_documents AS (
    SELECT definition.id, COALESCE(version.dsl, definition.draft_dsl) AS document
    FROM iot_rule_definition definition
    LEFT JOIN iot_rule_version version
      ON version.rule_id = definition.id AND version.version = definition.published_version
    WHERE definition.deleted = 0 AND definition.status <> 'ARCHIVED'
)
SELECT id FROM current_documents
WHERE document #>> '{scope,rootFact}' IN ('power.lowVoltageNode', 'room')
   OR document #>> '{when,source}' IN ('power.lowVoltageNode', 'lowVoltage.productionDevices', 'room', 'room.meterDevices')
   OR EXISTS (
       SELECT 1 FROM jsonb_path_query(document, '$.**') node
       WHERE node ->> 'left' IN ('device.nodeType', 'device.ratedCurrent', 'device.topologyLimitCurrent', 'device.currentAmpere', 'device.currentPlanBaseCurrentAmpere', 'power.lowVoltageNode.name', 'power.lowVoltageNode.enabled', 'lowVoltage.productionDeviceCount', 'room.name', 'room.projectName', 'meter.electricityUsage', 'meter.waterUsage', 'account.balance')
          OR node ->> 'right' IN ('device.nodeType', 'device.ratedCurrent', 'device.topologyLimitCurrent', 'device.currentAmpere', 'device.currentPlanBaseCurrentAmpere', 'power.lowVoltageNode.name', 'power.lowVoltageNode.enabled', 'lowVoltage.productionDeviceCount', 'room.name', 'room.projectName', 'meter.electricityUsage', 'meter.waterUsage', 'account.balance')
   );

UPDATE iot_rule_definition
SET status = 'DISABLED', validation = NULL, update_time = CURRENT_TIMESTAMP
WHERE id IN (SELECT id FROM retired_industry_rule);

UPDATE iot_rule_episode
SET state = 'DISABLED', ended_at = CURRENT_TIMESTAMP, end_reason = 'RULE_DISABLED',
    last_evaluated_at = CURRENT_TIMESTAMP
WHERE state = 'ACTIVE' AND rule_version_id IN (
    SELECT id FROM iot_rule_version WHERE rule_id IN (SELECT id FROM retired_industry_rule)
);
DROP TABLE retired_industry_rule;
