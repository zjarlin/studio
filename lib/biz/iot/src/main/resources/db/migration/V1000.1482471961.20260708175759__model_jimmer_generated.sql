ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "device_work_status";
ALTER TABLE "iot_product" DROP COLUMN IF EXISTS "device_type";
ALTER TABLE "iot_thing_model" DROP COLUMN IF EXISTS "event";
ALTER TABLE "iot_thing_model" DROP COLUMN IF EXISTS "property";
ALTER TABLE "iot_thing_model" DROP COLUMN IF EXISTS "property_type";
ALTER TABLE "iot_thing_model" DROP COLUMN IF EXISTS "property_unit";
ALTER TABLE "iot_thing_model" DROP COLUMN IF EXISTS "service";
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "event_spec" JSONB;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "property_spec" JSONB;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "service_spec" JSONB;
ALTER TABLE "iot_thing_model" ALTER COLUMN "type" SET NOT NULL;
COMMENT ON COLUMN "iot_thing_model"."event_spec" IS '
 事件配置。
';
COMMENT ON COLUMN "iot_thing_model"."property_spec" IS '
 属性配置。
';
COMMENT ON COLUMN "iot_thing_model"."service_spec" IS '
 服务配置。
';
