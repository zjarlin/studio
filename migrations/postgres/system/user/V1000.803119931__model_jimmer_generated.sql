CREATE TABLE IF NOT EXISTS "system_role" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "code" VARCHAR(255) NOT NULL,
  "sort" INTEGER,
  "name" VARCHAR(255),
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "status" INTEGER NOT NULL,
  "type" INTEGER,
  "data_scope" INTEGER,
  "data_scope_dept_ids" JSONB,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_role" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_role" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "code" VARCHAR(255) DEFAULT '';
UPDATE "system_role" SET "code" = '' WHERE "code" IS NULL;
ALTER TABLE "system_role" ALTER COLUMN "code" SET NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "sort" INTEGER;
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_role" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_role" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "type" INTEGER;
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "data_scope" INTEGER;
ALTER TABLE "system_role" ADD COLUMN IF NOT EXISTS "data_scope_dept_ids" JSONB;
ALTER TABLE "system_role" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "sort" DROP NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "type" DROP NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "data_scope" DROP NOT NULL;
ALTER TABLE "system_role" ALTER COLUMN "data_scope_dept_ids" DROP NOT NULL;
COMMENT ON TABLE "system_role" IS '
 角色。
';
COMMENT ON COLUMN "system_role"."type" IS '
 角色类型。
';
COMMENT ON COLUMN "system_role"."data_scope" IS '
 数据范围。
';
COMMENT ON COLUMN "system_role"."data_scope_dept_ids" IS '
 数据范围部门编号集合。
';
