CREATE TABLE IF NOT EXISTS "iot_push_recipient" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "deleted" INTEGER NOT NULL DEFAULT 0,
  "status" INTEGER NOT NULL DEFAULT 1,
  "name" VARCHAR(100) NOT NULL,
  "email" VARCHAR(100) NOT NULL,
  "mobile" VARCHAR(32) NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "iot_alert_config_push_recipient" (
  "alert_config_id" BIGINT NOT NULL,
  "push_recipient_id" BIGINT NOT NULL,
  PRIMARY KEY ("alert_config_id", "push_recipient_id")
);

INSERT INTO "iot_push_recipient" (
  "id",
  "create_time",
  "update_time",
  "updater",
  "creator",
  "tenant_id",
  "deleted",
  "status",
  "name",
  "email",
  "mobile"
)
SELECT
  users."id",
  users."create_time",
  users."update_time",
  users."updater",
  users."creator",
  users."tenant_id",
  0,
  users."status",
  COALESCE(
    NULLIF(TRIM(users."realname"), ''),
    NULLIF(TRIM(users."nickname"), ''),
    users."username"
  ),
  TRIM(users."email"),
  TRIM(users."mobile")
FROM "system_users" users
WHERE EXISTS (
  SELECT 1
  FROM "iot_alert_config_receive_user" relation
  WHERE relation."user_id" = users."id"
)
  AND NULLIF(TRIM(users."email"), '') IS NOT NULL
  AND NULLIF(TRIM(users."mobile"), '') IS NOT NULL
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "iot_alert_config_push_recipient" ("alert_config_id", "push_recipient_id")
SELECT old_relation."alert_config_id", old_relation."user_id"
FROM "iot_alert_config_receive_user" old_relation
INNER JOIN "iot_push_recipient" recipient ON recipient."id" = old_relation."user_id"
ON CONFLICT ("alert_config_id", "push_recipient_id") DO NOTHING;

DROP TABLE "iot_alert_config_receive_user";

COMMENT ON TABLE "iot_push_recipient" IS '推送人';
COMMENT ON TABLE "iot_alert_config_push_recipient" IS '告警配置与推送人关系';
