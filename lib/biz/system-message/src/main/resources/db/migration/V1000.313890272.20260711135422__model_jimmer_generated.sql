ALTER TABLE "system_user_message" DROP COLUMN IF EXISTS "footer_text";
ALTER TABLE "system_user_message" DROP COLUMN IF EXISTS "read_status";
ALTER TABLE "system_user_message" DROP COLUMN IF EXISTS "source_type";
ALTER TABLE "system_user_message" DROP COLUMN IF EXISTS "time_text";
ALTER TABLE "system_user_message" DROP COLUMN IF EXISTS "top_text";
ALTER TABLE "system_user_message" DROP COLUMN IF EXISTS "urgent_status_color";
ALTER TABLE "system_user_message" DROP COLUMN IF EXISTS "urgent_status_text";
CREATE TABLE IF NOT EXISTS "biz_mapping" (
  "from_id" BIGINT NOT NULL,
  "to_id" BIGINT NOT NULL,
  PRIMARY KEY ("from_id", "to_id")
);
CREATE TABLE IF NOT EXISTS "system_notice" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "title" VARCHAR(255) NOT NULL,
  "content" VARCHAR(255),
  "source_name" VARCHAR(255),
  "message_type" VARCHAR(255) NOT NULL,
  "level" VARCHAR(255),
  "publisher_dept" VARCHAR(255),
  "start_time" TIMESTAMP,
  "end_time" TIMESTAMP,
  PRIMARY KEY ("id")
);
COMMENT ON TABLE "system_notice" IS '
 通知公告。
';
COMMENT ON COLUMN "system_notice"."content" IS '
 内容。
';
COMMENT ON COLUMN "system_notice"."end_time" IS '
 生效结束时间。
';
COMMENT ON COLUMN "system_notice"."level" IS '
 级别：0-普通，1-重要，2-紧急。
';
COMMENT ON COLUMN "system_notice"."message_type" IS '
 消息类型：notice / announcement。
';
COMMENT ON COLUMN "system_notice"."publisher_dept" IS '
 发布部门。
';
COMMENT ON COLUMN "system_notice"."source_name" IS '
 来源名称。
';
COMMENT ON COLUMN "system_notice"."start_time" IS '
 生效开始时间。
';
COMMENT ON COLUMN "system_notice"."title" IS '
 标题。
';
