ALTER TABLE "iot_device"
    ADD COLUMN IF NOT EXISTS "rated_current" DOUBLE PRECISION;

COMMENT ON COLUMN "iot_device"."rated_current" IS '额定电流。';
