CREATE TABLE IF NOT EXISTS "system_notify_message" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "user_id" BIGINT NOT NULL,
  "user_type" INTEGER NOT NULL,
  "template_id" BIGINT,
  "template_code" VARCHAR(255),
  "template_type" INTEGER,
  "template_nickname" VARCHAR(255),
  "template_content" VARCHAR(255),
  "template_params" JSONB,
  "read_status" BOOLEAN NOT NULL,
  "read_time" TIMESTAMP,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_notify_template" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "remark" VARCHAR(255),
  "status" INTEGER NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "code" VARCHAR(255) NOT NULL,
  "type" INTEGER NOT NULL,
  "nickname" VARCHAR(255),
  "content" VARCHAR(255) NOT NULL,
  "params" JSONB,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_notify_message" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "user_id" BIGINT DEFAULT 0;
UPDATE "system_notify_message" SET "user_id" = 0 WHERE "user_id" IS NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "user_id" SET NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "user_id" DROP DEFAULT;
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "user_type" INTEGER DEFAULT 0;
UPDATE "system_notify_message" SET "user_type" = 0 WHERE "user_type" IS NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "user_type" SET NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "user_type" DROP DEFAULT;
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "template_id" BIGINT;
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "template_code" VARCHAR(255);
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "template_type" INTEGER;
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "template_nickname" VARCHAR(255);
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "template_content" VARCHAR(255);
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "template_params" JSONB;
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "read_status" BOOLEAN DEFAULT FALSE;
UPDATE "system_notify_message" SET "read_status" = FALSE WHERE "read_status" IS NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "read_status" SET NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "read_status" DROP DEFAULT;
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "read_time" TIMESTAMP;
ALTER TABLE "system_notify_message" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "template_id" DROP NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "template_code" DROP NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "template_type" DROP NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "template_nickname" DROP NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "template_content" DROP NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "template_params" DROP NOT NULL;
ALTER TABLE "system_notify_message" ALTER COLUMN "read_time" DROP NOT NULL;
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_notify_template" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_notify_template" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255) DEFAULT '';
UPDATE "system_notify_template" SET "name" = '' WHERE "name" IS NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "name" SET NOT NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "code" VARCHAR(255) DEFAULT '';
UPDATE "system_notify_template" SET "code" = '' WHERE "code" IS NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "code" SET NOT NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "type" INTEGER DEFAULT 0;
UPDATE "system_notify_template" SET "type" = 0 WHERE "type" IS NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "type" SET NOT NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "nickname" VARCHAR(255);
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "content" VARCHAR(255) DEFAULT '';
UPDATE "system_notify_template" SET "content" = '' WHERE "content" IS NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "content" SET NOT NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "content" DROP DEFAULT;
ALTER TABLE "system_notify_template" ADD COLUMN IF NOT EXISTS "params" JSONB;
ALTER TABLE "system_notify_template" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "nickname" DROP NOT NULL;
ALTER TABLE "system_notify_template" ALTER COLUMN "params" DROP NOT NULL;
COMMENT ON TABLE "system_notify_message" IS '
 站内信消息。
';
COMMENT ON COLUMN "system_notify_message"."user_id" IS '
 用户编号。
';
COMMENT ON COLUMN "system_notify_message"."user_type" IS '
 用户类型。
';
COMMENT ON COLUMN "system_notify_message"."template_id" IS '
 站内信模板。
';
COMMENT ON COLUMN "system_notify_message"."template_code" IS '
 模板编码。
';
COMMENT ON COLUMN "system_notify_message"."template_type" IS '
 模板类型。
';
COMMENT ON COLUMN "system_notify_message"."template_nickname" IS '
 模板发送人名称。
';
COMMENT ON COLUMN "system_notify_message"."template_content" IS '
 模板内容。
';
COMMENT ON COLUMN "system_notify_message"."template_params" IS '
 模板参数。
';
COMMENT ON COLUMN "system_notify_message"."read_status" IS '
 是否已读。
';
COMMENT ON COLUMN "system_notify_message"."read_time" IS '
 阅读时间。
';
