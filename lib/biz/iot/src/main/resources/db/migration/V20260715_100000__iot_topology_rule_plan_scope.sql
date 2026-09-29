ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "rule_plan_id" BIGINT;
ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "rule_plan_id" BIGINT;
ALTER TABLE "iot_rule_engine_rule" DROP COLUMN IF EXISTS "rule_plan_id";

CREATE INDEX IF NOT EXISTS "idx_iot_device_rule_plan" ON "iot_device" ("rule_plan_id");
CREATE INDEX IF NOT EXISTS "idx_iot_device_relation_rule_plan" ON "iot_device_relation" ("rule_plan_id");
CREATE INDEX IF NOT EXISTS "idx_iot_device_relation_plan_to_relation" ON "iot_device_relation" ("rule_plan_id", "to_device_id", "relation");

COMMENT ON COLUMN "iot_device"."rule_plan_id" IS '天津规则方案作用域 ID';
COMMENT ON COLUMN "iot_device_relation"."rule_plan_id" IS '天津规则方案作用域 ID';
