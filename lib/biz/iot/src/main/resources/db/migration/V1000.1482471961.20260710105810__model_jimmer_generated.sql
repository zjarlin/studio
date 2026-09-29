ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "power_supply_type" TEXT;
COMMENT ON COLUMN "iot_device"."power_supply_type" IS '供电拓扑类型。 ';
