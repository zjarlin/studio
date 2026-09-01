ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "device_family" VARCHAR(255);
COMMENT ON COLUMN "iot_device"."device_family" IS '设备类别。 ';
