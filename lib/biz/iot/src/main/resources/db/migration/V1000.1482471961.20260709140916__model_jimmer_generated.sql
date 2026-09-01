CREATE TABLE IF NOT EXISTS "device_category_mapping" (
  "device_id" BIGINT NOT NULL,
  "iot_device_category_do_id" BIGINT NOT NULL,
  PRIMARY KEY ("device_id", "iot_device_category_do_id")
);
INSERT INTO "device_category_mapping" ("device_id", "iot_device_category_do_id")
SELECT "id", "category_id"
FROM "iot_device"
WHERE "category_id" IS NOT NULL
ON CONFLICT ("device_id", "iot_device_category_do_id") DO NOTHING;
ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "category_id";
