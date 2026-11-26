DROP INDEX IF EXISTS "uk_iot_device_device_key";
ALTER TABLE "iot_device" ALTER COLUMN "device_key" DROP NOT NULL;
