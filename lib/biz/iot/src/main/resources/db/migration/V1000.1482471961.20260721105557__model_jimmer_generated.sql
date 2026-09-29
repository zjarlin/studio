CREATE TABLE IF NOT EXISTS "iot_device_command" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "device_id" BIGINT,
  "thing_model_id" BIGINT,
  "protocol_type" VARCHAR(255),
  "request_params" TEXT,
  "success" BOOLEAN NOT NULL,
  "response_result" TEXT,
  "error_message" TEXT,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_device_event" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "device_id" BIGINT,
  "event_type" TEXT NOT NULL,
  "event_content" VARCHAR(255),
  "description" VARCHAR(255),
  "event_time" TIMESTAMP NOT NULL,
  PRIMARY KEY ("id")
);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "device_status" VARCHAR(255);
COMMENT ON COLUMN "iot_device"."device_status" IS '设备连接状态。 ';
COMMENT ON TABLE "iot_device_command" IS '
 设备命令下发日志。
';
COMMENT ON COLUMN "iot_device_command"."device_id" IS '设备。 ';
COMMENT ON COLUMN "iot_device_command"."error_message" IS '错误信息。 ';
COMMENT ON COLUMN "iot_device_command"."protocol_type" IS '协议类型（S7/Modbus/HTTP/MQTT）。 ';
COMMENT ON COLUMN "iot_device_command"."request_params" IS '命令参数（JSON）。 ';
COMMENT ON COLUMN "iot_device_command"."response_result" IS '返回结果（JSON）。 ';
COMMENT ON COLUMN "iot_device_command"."success" IS '是否成功。 ';
COMMENT ON COLUMN "iot_device_command"."thing_model_id" IS '物模型。 ';
COMMENT ON TABLE "iot_device_event" IS '
 IoT 设备事件记录。
';
COMMENT ON COLUMN "iot_device_event"."description" IS '
 事件描述。
';
COMMENT ON COLUMN "iot_device_event"."device_id" IS '
 关联设备。
';
COMMENT ON COLUMN "iot_device_event"."event_content" IS '
 事件内容。
';
COMMENT ON COLUMN "iot_device_event"."event_time" IS '
 事件时间。
';
COMMENT ON COLUMN "iot_device_event"."event_type" IS '
 事件类型。
';
