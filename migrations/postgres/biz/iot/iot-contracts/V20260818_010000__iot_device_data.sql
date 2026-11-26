CREATE TABLE IF NOT EXISTS "iot_device_data" (
    "id" BIGINT NOT NULL,
    "create_time" TIMESTAMP NOT NULL,
    "update_time" TIMESTAMP,
    "device_id" BIGINT,
    "attribute_key" TEXT NOT NULL,
    "attribute_value" TEXT NOT NULL,
    "description" TEXT,
    "upload_time" TIMESTAMP NOT NULL,
    PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "idx_device_data_curve"
    ON "iot_device_data" ("device_id", "attribute_key", "upload_time");

COMMENT ON TABLE "iot_device_data" IS '设备属性遥测记录。';
