ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "install_date" DATE;
COMMENT ON COLUMN "iot_device"."install_date" IS '安装日期。 ';
