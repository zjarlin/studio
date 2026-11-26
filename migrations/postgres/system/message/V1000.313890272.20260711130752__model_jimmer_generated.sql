CREATE TABLE IF NOT EXISTS "system_user_message" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "user_id" BIGINT,
  "type" VARCHAR(255) NOT NULL,
  "source_id" BIGINT,
  "source_name" VARCHAR(255),
  "urgent_status" VARCHAR(255),
  "title" VARCHAR(255),
  "content" VARCHAR(255),
  "params" JSONB,
  "read_time" TIMESTAMP,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_user_message" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "user_id" BIGINT;
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "type" VARCHAR(255) DEFAULT '';
UPDATE "system_user_message" SET "type" = '' WHERE "type" IS NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "type" SET NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "source_id" BIGINT;
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "source_name" VARCHAR(255);
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "urgent_status" VARCHAR(255);
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "title" VARCHAR(255);
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "content" VARCHAR(255);
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "params" JSONB;
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "read_time" TIMESTAMP;
ALTER TABLE "system_user_message" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "user_id" DROP NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "source_id" DROP NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "source_name" DROP NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "urgent_status" DROP NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "title" DROP NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "content" DROP NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "params" DROP NOT NULL;
ALTER TABLE "system_user_message" ALTER COLUMN "read_time" DROP NOT NULL;
COMMENT ON TABLE "system_user_message" IS '
 统一用户消息。
';
COMMENT ON COLUMN "system_user_message"."user_id" IS '
 接收用户。
';
COMMENT ON COLUMN "system_user_message"."type" IS '
 消息类型。
';
COMMENT ON COLUMN "system_user_message"."source_id" IS '
 来源业务编号。
';
COMMENT ON COLUMN "system_user_message"."source_name" IS '
 来源名称。
';
COMMENT ON COLUMN "system_user_message"."urgent_status" IS '
 紧急状态。
';
COMMENT ON COLUMN "system_user_message"."title" IS '
 标题。
';
COMMENT ON COLUMN "system_user_message"."content" IS '
 内容。
';
COMMENT ON COLUMN "system_user_message"."params" IS '
 消息参数。
';
COMMENT ON COLUMN "system_user_message"."read_time" IS '
 阅读时间。
';
