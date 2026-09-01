CREATE TABLE IF NOT EXISTS "iot_fault_alarm" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "device_id" BIGINT,
  "rule_code" VARCHAR(255),
  "rule_name" VARCHAR(255),
  "alarm_level" TEXT,
  "alarm_status" TEXT,
  "alarm_type" VARCHAR(255),
  "fault_type" VARCHAR(255),
  "trigger_source" TEXT,
  "metric_code" VARCHAR(255),
  "metric_name" VARCHAR(255),
  "metric_value" VARCHAR(255),
  "threshold_value" VARCHAR(255),
  "alarm_content" VARCHAR(255),
  "alarm_time" TIMESTAMP,
  "recover_time" TIMESTAMP,
  "process_status" TEXT,
  "process_description" VARCHAR(255),
  "processor_id" BIGINT,
  "process_time" TIMESTAMP,
  PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "uk_iot_device_name" ON "iot_device" ("name");
CREATE UNIQUE INDEX IF NOT EXISTS "uk_iot_device_category_name" ON "iot_device_category" ("name");
CREATE UNIQUE INDEX IF NOT EXISTS "uk_iot_product_name" ON "iot_product" ("name");
CREATE UNIQUE INDEX IF NOT EXISTS "uk_iot_product_category_name" ON "iot_product_category" ("name");
CREATE UNIQUE INDEX IF NOT EXISTS "uk_iot_protocol_name" ON "iot_protocol" ("name");
CREATE UNIQUE INDEX IF NOT EXISTS "uk_iot_thing_model_name" ON "iot_thing_model" ("name");
COMMENT ON TABLE "iot_fault_alarm" IS '
 IoT 设备故障告警记录。
';
COMMENT ON COLUMN "iot_fault_alarm"."alarm_content" IS '
 告警内容。
';
COMMENT ON COLUMN "iot_fault_alarm"."alarm_level" IS '
 告警等级。
';
COMMENT ON COLUMN "iot_fault_alarm"."alarm_status" IS '
 告警状态。
';
COMMENT ON COLUMN "iot_fault_alarm"."alarm_time" IS '
 告警时间。
';
COMMENT ON COLUMN "iot_fault_alarm"."alarm_type" IS '
 告警类型。
';
COMMENT ON COLUMN "iot_fault_alarm"."device_id" IS '
 关联 IoT 设备。
';
COMMENT ON COLUMN "iot_fault_alarm"."fault_type" IS '
 故障类型。
';
COMMENT ON COLUMN "iot_fault_alarm"."metric_code" IS '
 指标编码。
';
COMMENT ON COLUMN "iot_fault_alarm"."metric_name" IS '
 指标名称。
';
COMMENT ON COLUMN "iot_fault_alarm"."metric_value" IS '
 实时值。
';
COMMENT ON COLUMN "iot_fault_alarm"."process_description" IS '
 处理描述。
';
COMMENT ON COLUMN "iot_fault_alarm"."process_status" IS '
 处理状态。
';
COMMENT ON COLUMN "iot_fault_alarm"."process_time" IS '
 处理时间。
';
COMMENT ON COLUMN "iot_fault_alarm"."processor_id" IS '
 处理人。
';
COMMENT ON COLUMN "iot_fault_alarm"."recover_time" IS '
 恢复时间。
';
COMMENT ON COLUMN "iot_fault_alarm"."rule_code" IS '
 触发规则编码。
';
COMMENT ON COLUMN "iot_fault_alarm"."rule_name" IS '
 触发规则名称。
';
COMMENT ON COLUMN "iot_fault_alarm"."threshold_value" IS '
 阈值。
';
COMMENT ON COLUMN "iot_fault_alarm"."trigger_source" IS '
 触发来源。
';
COMMENT ON COLUMN "iot_protocol"."protocol_type" IS '
 接入协议类型，参见 [cn.iocoder.yudao.module.iot.product.enums.EnumIotProtocolType]。
';
