ALTER TABLE "iot_device"
  DROP COLUMN IF EXISTS "device_type";

ALTER TABLE "iot_device"
  ALTER COLUMN "status" DROP DEFAULT;
