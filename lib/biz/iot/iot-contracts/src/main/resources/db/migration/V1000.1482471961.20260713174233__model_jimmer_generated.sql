ALTER TABLE "iot_device_category" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "iot_device_category"
  ALTER COLUMN "type" TYPE VARCHAR(255)
  USING "type"::VARCHAR(255);
