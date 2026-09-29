ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "rated_current" DOUBLE PRECISION;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "iot_device" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "iot_device" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "status" DROP DEFAULT;
COMMENT ON COLUMN "iot_device"."rated_current" IS '额定电流。 ';
