ALTER TABLE "iot_device"
  ADD COLUMN IF NOT EXISTS "device_family" VARCHAR(255);
