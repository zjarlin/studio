DROP INDEX IF EXISTS "uk_iot_rule_engine_rule_code";

ALTER TABLE "iot_rule_engine_rule"
  DROP COLUMN IF EXISTS "rule_code";
