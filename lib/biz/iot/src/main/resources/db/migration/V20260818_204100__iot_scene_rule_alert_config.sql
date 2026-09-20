CREATE TABLE IF NOT EXISTS "iot_scene_rule" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "deleted" INTEGER NOT NULL DEFAULT 0,
  "status" INTEGER NOT NULL DEFAULT 1,
  "name" VARCHAR(50) NOT NULL,
  "description" VARCHAR(200),
  "last_trigger_time" TIMESTAMP,
  "triggers" JSONB NOT NULL,
  "actions" JSONB NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "iot_alert_config" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "deleted" INTEGER NOT NULL DEFAULT 0,
  "status" INTEGER NOT NULL DEFAULT 1,
  "name" VARCHAR(100) NOT NULL,
  "description" VARCHAR(500),
  "level" INTEGER NOT NULL,
  "receive_types" JSONB NOT NULL,
  "sms_template_code" VARCHAR(100),
  "mail_template_code" VARCHAR(100),
  "notify_template_code" VARCHAR(100),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "iot_alert_config_scene_rule" (
  "alert_config_id" BIGINT NOT NULL,
  "scene_rule_id" BIGINT NOT NULL,
  PRIMARY KEY ("alert_config_id", "scene_rule_id")
);

CREATE TABLE IF NOT EXISTS "iot_alert_config_receive_user" (
  "alert_config_id" BIGINT NOT NULL,
  "user_id" BIGINT NOT NULL,
  PRIMARY KEY ("alert_config_id", "user_id")
);

COMMENT ON TABLE "iot_scene_rule" IS 'IoT 场景联动规则';
COMMENT ON TABLE "iot_alert_config" IS 'IoT 告警配置';
