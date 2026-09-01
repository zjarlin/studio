ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'iot_device'
          AND column_name = 'device_name'
    ) THEN
        EXECUTE '
            UPDATE "iot_device"
            SET "name" = "device_name"
            WHERE ("name" IS NULL OR "name" = '''')
              AND "device_name" IS NOT NULL
        ';
    END IF;
END $$;

ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "device_name";

COMMENT ON COLUMN "iot_device"."name" IS '设备名称。';
