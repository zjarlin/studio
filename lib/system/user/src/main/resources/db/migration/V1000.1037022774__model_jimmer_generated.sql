CREATE TABLE IF NOT EXISTS "system_dept" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "name" VARCHAR(255),
  "tenant_id" BIGINT,
  "sort" INTEGER,
  "parent_id" BIGINT,
  "status" INTEGER NOT NULL,
  "leader_user_id" BIGINT,
  "phone" VARCHAR(255),
  "email" VARCHAR(255),
  PRIMARY KEY ("id")
);
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_dept" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_dept" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "sort" INTEGER;
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "parent_id" BIGINT;
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_dept" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_dept" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "leader_user_id" BIGINT;
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "phone" VARCHAR(255);
ALTER TABLE "system_dept" ADD COLUMN IF NOT EXISTS "email" VARCHAR(255);
ALTER TABLE "system_dept" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "sort" DROP NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "parent_id" DROP NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "leader_user_id" DROP NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "phone" DROP NOT NULL;
ALTER TABLE "system_dept" ALTER COLUMN "email" DROP NOT NULL;
COMMENT ON TABLE "system_dept" IS '
 部门。
';
COMMENT ON COLUMN "system_dept"."leader_user_id" IS '
 负责人编号。
';
COMMENT ON COLUMN "system_dept"."phone" IS '
 联系电话。
';
COMMENT ON COLUMN "system_dept"."email" IS '
 邮箱。
';
