ALTER TABLE "iot_device"
    RENAME COLUMN "power_supply_type" TO "node_type";

COMMENT ON COLUMN "iot_device"."node_type" IS '节点类型树字典节点编码。';

ALTER INDEX IF EXISTS "idx_iot_device_power_supply_type"
    RENAME TO "idx_iot_device_node_type";

UPDATE "iot_device"
SET "node_type" = 'device'
WHERE "node_type" IS NULL OR "node_type" = '';

ALTER TABLE "iot_device"
    ALTER COLUMN "node_type" TYPE VARCHAR(255);
