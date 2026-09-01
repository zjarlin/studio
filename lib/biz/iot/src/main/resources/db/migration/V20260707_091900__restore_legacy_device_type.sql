ALTER TABLE "iot_device"
  ADD COLUMN IF NOT EXISTS "device_type" VARCHAR(255);
