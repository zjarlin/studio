CREATE TABLE IF NOT EXISTS "system_notice" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "title" VARCHAR(255) NOT NULL,
  "content" VARCHAR(255),
  "message_type" VARCHAR(255) NOT NULL,
  "source_name" VARCHAR(255),
  "level" VARCHAR(255),
  "publisher_dept" VARCHAR(255),
  "user_ids" JSONB,
  "dept_ids" JSONB,
  "role_ids" JSONB,
  "published_time" TIMESTAMP,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_notice" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_notice" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "title" VARCHAR(255) DEFAULT '';
UPDATE "system_notice" SET "title" = '' WHERE "title" IS NULL;
ALTER TABLE "system_notice" ALTER COLUMN "title" SET NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "title" DROP DEFAULT;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "content" VARCHAR(255);
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "message_type" VARCHAR(255) DEFAULT '';
UPDATE "system_notice" SET "message_type" = '' WHERE "message_type" IS NULL;
ALTER TABLE "system_notice" ALTER COLUMN "message_type" SET NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "message_type" DROP DEFAULT;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "source_name" VARCHAR(255);
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "level" VARCHAR(255);
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "publisher_dept" VARCHAR(255);
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "user_ids" JSONB;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "dept_ids" JSONB;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "role_ids" JSONB;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "published_time" TIMESTAMP;
ALTER TABLE "system_notice" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "content" DROP NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "source_name" DROP NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "level" DROP NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "publisher_dept" DROP NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "user_ids" DROP NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "dept_ids" DROP NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "role_ids" DROP NOT NULL;
ALTER TABLE "system_notice" ALTER COLUMN "published_time" DROP NOT NULL;
COMMENT ON TABLE "system_notice" IS '
 通知公告。
';
COMMENT ON COLUMN "system_notice"."title" IS '
 标题。
';
COMMENT ON COLUMN "system_notice"."content" IS '
 内容。
';
COMMENT ON COLUMN "system_notice"."message_type" IS '
 消息类型：notice / announcement。
';
COMMENT ON COLUMN "system_notice"."source_name" IS '
 来源名称。
';
COMMENT ON COLUMN "system_notice"."level" IS '
 级别：0-普通，1-重要，2-紧急。
';
COMMENT ON COLUMN "system_notice"."publisher_dept" IS '
 发布部门。
';
COMMENT ON COLUMN "system_notice"."user_ids" IS '
 指定接收用户 ID 列表。
';
COMMENT ON COLUMN "system_notice"."dept_ids" IS '
 按部门接收的部门 ID 列表。
';
COMMENT ON COLUMN "system_notice"."role_ids" IS '
 按角色接收的角色 ID 列表。
';
COMMENT ON COLUMN "system_notice"."published_time" IS '
 发布时间。
';
