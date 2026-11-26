CREATE TABLE IF NOT EXISTS "system_tenant" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "status" INTEGER NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "contact_user_id" BIGINT,
  "contact_name" VARCHAR(255),
  "contact_mobile" VARCHAR(255),
  "websites" JSONB,
  "package_id" BIGINT,
  "expire_time" TIMESTAMP,
  "account_count" INTEGER,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_tenant_package" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "remark" VARCHAR(255),
  "name" VARCHAR(255) NOT NULL,
  "status" INTEGER NOT NULL,
  "menu_ids" JSONB,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_tenant" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_tenant" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255) DEFAULT '';
UPDATE "system_tenant" SET "name" = '' WHERE "name" IS NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "name" SET NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "contact_user_id" BIGINT;
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "contact_name" VARCHAR(255);
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "contact_mobile" VARCHAR(255);
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "websites" JSONB;
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "package_id" BIGINT;
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "expire_time" TIMESTAMP;
ALTER TABLE "system_tenant" ADD COLUMN IF NOT EXISTS "account_count" INTEGER;
ALTER TABLE "system_tenant" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "contact_user_id" DROP NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "contact_name" DROP NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "contact_mobile" DROP NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "websites" DROP NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "package_id" DROP NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "expire_time" DROP NOT NULL;
ALTER TABLE "system_tenant" ALTER COLUMN "account_count" DROP NOT NULL;
ALTER TABLE "system_tenant_package" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_tenant_package" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_tenant_package" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_tenant_package" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_tenant_package" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_tenant_package" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_tenant_package" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_tenant_package" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_tenant_package" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "system_tenant_package" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255) DEFAULT '';
UPDATE "system_tenant_package" SET "name" = '' WHERE "name" IS NULL;
ALTER TABLE "system_tenant_package" ALTER COLUMN "name" SET NOT NULL;
ALTER TABLE "system_tenant_package" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_tenant_package" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_tenant_package" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_tenant_package" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_tenant_package" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_tenant_package" ADD COLUMN IF NOT EXISTS "menu_ids" JSONB;
ALTER TABLE "system_tenant_package" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_tenant_package" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_tenant_package" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_tenant_package" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "system_tenant_package" ALTER COLUMN "menu_ids" DROP NOT NULL;
COMMENT ON TABLE "system_tenant" IS '
 租户实体。
 
 用于多租户系统中标识和管理不同的租户信息，包括租户基本信息、联系方式、
 状态、配额等。
';
COMMENT ON COLUMN "system_tenant"."name" IS '
 租户名称。
';
COMMENT ON COLUMN "system_tenant"."contact_user_id" IS '
 联系人用户。
';
COMMENT ON COLUMN "system_tenant"."contact_name" IS '
 联系人姓名。
';
COMMENT ON COLUMN "system_tenant"."contact_mobile" IS '
 联系人手机号。
';
COMMENT ON COLUMN "system_tenant"."websites" IS '
 租户绑定的网站域名列表。
 使用 JSON 序列化存储在数据库中。
';
COMMENT ON COLUMN "system_tenant"."package_id" IS '
 租户套餐。
 关联到租户套餐表，用于定义租户的功能权限和配额。
';
COMMENT ON COLUMN "system_tenant"."expire_time" IS '
 租户过期时间。
 标识租户服务的到期时间，为空表示永久有效。
';
COMMENT ON COLUMN "system_tenant"."account_count" IS '
 租户可创建的账号数量上限。
 为空表示不限制账号数量。
';
COMMENT ON TABLE "system_tenant_package" IS '
 租户套餐。
';
