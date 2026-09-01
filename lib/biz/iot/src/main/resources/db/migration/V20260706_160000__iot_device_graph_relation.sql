CREATE TABLE IF NOT EXISTS "iot_device_relation" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP,
  "update_time" TIMESTAMP,
  "creator" VARCHAR(64),
  "updater" VARCHAR(64),
  "deleted" BOOLEAN,
  "remark" TEXT,
  "from_device_id" BIGINT,
  "to_device_id" BIGINT,
  "relation" VARCHAR(255),
  CONSTRAINT "pk_iot_device_relation" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "idx_iot_device_relation_from_device_id"
  ON "iot_device_relation" ("from_device_id");

CREATE INDEX IF NOT EXISTS "idx_iot_device_relation_to_device_id"
  ON "iot_device_relation" ("to_device_id");

CREATE INDEX IF NOT EXISTS "idx_iot_device_relation_relation"
  ON "iot_device_relation" ("relation");

ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "gateway_id";

COMMENT ON TABLE "iot_device_relation" IS 'IoT 设备图关系。';
COMMENT ON COLUMN "iot_device_relation"."from_device_id" IS '起始设备。';
COMMENT ON COLUMN "iot_device_relation"."to_device_id" IS '目标设备。';
COMMENT ON COLUMN "iot_device_relation"."relation" IS '关系类型。';
