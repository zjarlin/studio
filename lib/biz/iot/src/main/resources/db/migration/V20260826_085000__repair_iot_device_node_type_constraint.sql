UPDATE "iot_device"
SET "node_type" = 'DEVICE'
WHERE "node_type" IS NULL OR BTRIM("node_type") = '';

ALTER TABLE "iot_device"
    ALTER COLUMN "node_type" SET DEFAULT 'DEVICE',
    ALTER COLUMN "node_type" SET NOT NULL;
