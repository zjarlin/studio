ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "type" TEXT;

UPDATE "iot_device_category"
SET "type" = 'FOLDER'
WHERE "type" IS NULL OR "type" = '';

ALTER TABLE "iot_device_category" ALTER COLUMN "type" SET DEFAULT 'FOLDER';

COMMENT ON COLUMN "iot_device_category"."type" IS '设备分类类型：FOLDER 文件夹，BRAND 品牌。';
