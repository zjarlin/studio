ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "display_config" TEXT;
COMMENT ON COLUMN "iot_device"."display_config" IS '设备二维或三维展示配置。 ';
