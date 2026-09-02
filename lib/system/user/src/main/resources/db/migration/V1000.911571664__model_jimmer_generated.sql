CREATE TABLE IF NOT EXISTS "system_users" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "status" INTEGER NOT NULL,
  "username" VARCHAR(255) NOT NULL,
  "password" VARCHAR(255),
  "nickname" VARCHAR(255),
  "dept_id" BIGINT,
  "email" VARCHAR(255),
  "mobile" VARCHAR(255),
  "sex" INTEGER,
  "avatar" VARCHAR(255),
  "login_ip" VARCHAR(255),
  "login_date" TIMESTAMP,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_users" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_users" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_users" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_users" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "username" VARCHAR(255) DEFAULT '';
UPDATE "system_users" SET "username" = '' WHERE "username" IS NULL;
ALTER TABLE "system_users" ALTER COLUMN "username" SET NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "username" DROP DEFAULT;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "password" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "nickname" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "dept_id" BIGINT;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "email" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "mobile" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "sex" INTEGER;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "avatar" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "login_ip" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "login_date" TIMESTAMP;
ALTER TABLE "system_users" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "password" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "nickname" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "dept_id" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "mobile" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "sex" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "avatar" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "login_ip" DROP NOT NULL;
ALTER TABLE "system_users" ALTER COLUMN "login_date" DROP NOT NULL;
COMMENT ON TABLE "system_users" IS '
 管理后台用户。
';
COMMENT ON COLUMN "system_users"."username" IS '
 用户账号。
';
COMMENT ON COLUMN "system_users"."password" IS '
 加密密码。
';
COMMENT ON COLUMN "system_users"."nickname" IS '
 用户昵称。
';
COMMENT ON COLUMN "system_users"."dept_id" IS '
 部门。
';
COMMENT ON COLUMN "system_users"."email" IS '
 用户邮箱。
';
COMMENT ON COLUMN "system_users"."mobile" IS '
 电话
';
COMMENT ON COLUMN "system_users"."sex" IS '
 用户性别。
';
COMMENT ON COLUMN "system_users"."avatar" IS '
 用户头像。
';
COMMENT ON COLUMN "system_users"."login_ip" IS '
 最后登录 IP。
';
COMMENT ON COLUMN "system_users"."login_date" IS '
 最后登录时间。
';
