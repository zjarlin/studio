ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "capacity";
ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "correspond_flag";
ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "power_off";
ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "start_flag";
COMMENT ON COLUMN "iot_device"."limit_current" IS '供电拓扑节点限值电流。 ';
