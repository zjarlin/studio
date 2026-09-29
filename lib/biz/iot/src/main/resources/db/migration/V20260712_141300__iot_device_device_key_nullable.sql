ALTER TABLE "iot_device"
    ALTER COLUMN "device_key" DROP NOT NULL;

UPDATE "iot_device"
SET "device_key" = NULL,
    "update_time" = CURRENT_TIMESTAMP
WHERE "device_key" = '';

DROP INDEX IF EXISTS "uk_iot_device_device_key";

CREATE UNIQUE INDEX IF NOT EXISTS "uk_iot_device_device_key"
    ON "iot_device" ("device_key")
    WHERE "device_key" IS NOT NULL AND "device_key" <> '';
