ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "device_work_status" VARCHAR(255);
COMMENT ON COLUMN "iot_device"."device_work_status" IS '
 设备运行状态
';
