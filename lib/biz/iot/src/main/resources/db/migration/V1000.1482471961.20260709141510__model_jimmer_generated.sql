ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "limit_current" VARCHAR(255);
COMMENT ON COLUMN "iot_device_category"."limit_current" IS '
 限值电流。
';
