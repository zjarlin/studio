ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP;
UPDATE "iot_device_relation" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "create_time" SET NOT NULL;

ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "deleted" INTEGER;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'iot_device_relation'
          AND column_name = 'deleted'
          AND data_type = 'boolean'
    ) THEN
        ALTER TABLE "iot_device_relation"
            ALTER COLUMN "deleted" TYPE INTEGER
            USING CASE WHEN "deleted" THEN 1 ELSE 0 END;
    END IF;
END $$;

UPDATE "iot_device_relation" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "deleted" SET NOT NULL;

ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "type" VARCHAR(255);
