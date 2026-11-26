ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "handler_id" BIGINT;

COMMENT ON COLUMN "iot_maintenance_plan"."handler_id" IS '负责人。';
