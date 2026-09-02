CREATE TABLE IF NOT EXISTS "infra_config" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "remark" VARCHAR(255),
  "category" VARCHAR(255) NOT NULL,
  "type" INTEGER NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "config_key" VARCHAR(255) NOT NULL,
  "value" VARCHAR(255) NOT NULL,
  "visible" BOOLEAN NOT NULL,
  PRIMARY KEY ("id")
);
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "infra_config" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "infra_config" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "infra_config" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "category" VARCHAR(255) DEFAULT '';
UPDATE "infra_config" SET "category" = '' WHERE "category" IS NULL;
ALTER TABLE "infra_config" ALTER COLUMN "category" SET NOT NULL;
ALTER TABLE "infra_config" ALTER COLUMN "category" DROP DEFAULT;
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "type" INTEGER DEFAULT 0;
UPDATE "infra_config" SET "type" = 0 WHERE "type" IS NULL;
ALTER TABLE "infra_config" ALTER COLUMN "type" SET NOT NULL;
ALTER TABLE "infra_config" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255) DEFAULT '';
UPDATE "infra_config" SET "name" = '' WHERE "name" IS NULL;
ALTER TABLE "infra_config" ALTER COLUMN "name" SET NOT NULL;
ALTER TABLE "infra_config" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "config_key" VARCHAR(255) DEFAULT '';
UPDATE "infra_config" SET "config_key" = '' WHERE "config_key" IS NULL;
ALTER TABLE "infra_config" ALTER COLUMN "config_key" SET NOT NULL;
ALTER TABLE "infra_config" ALTER COLUMN "config_key" DROP DEFAULT;
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "value" VARCHAR(255) DEFAULT '';
UPDATE "infra_config" SET "value" = '' WHERE "value" IS NULL;
ALTER TABLE "infra_config" ALTER COLUMN "value" SET NOT NULL;
ALTER TABLE "infra_config" ALTER COLUMN "value" DROP DEFAULT;
ALTER TABLE "infra_config" ADD COLUMN IF NOT EXISTS "visible" BOOLEAN DEFAULT FALSE;
UPDATE "infra_config" SET "visible" = FALSE WHERE "visible" IS NULL;
ALTER TABLE "infra_config" ALTER COLUMN "visible" SET NOT NULL;
ALTER TABLE "infra_config" ALTER COLUMN "visible" DROP DEFAULT;
ALTER TABLE "infra_config" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "infra_config" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "infra_config" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "infra_config" ALTER COLUMN "remark" DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "uk_infra_config_config_key" ON "infra_config" ("config_key");
COMMENT ON TABLE "infra_config" IS '
 参数配置。
';
COMMENT ON COLUMN "infra_config"."category" IS '
 参数分组。
';
COMMENT ON COLUMN "infra_config"."type" IS '
 参数类型。
';
COMMENT ON COLUMN "infra_config"."name" IS '
 参数名称。
';
COMMENT ON COLUMN "infra_config"."config_key" IS '
 参数键名。
';
COMMENT ON COLUMN "infra_config"."value" IS '
 参数键值。
';
COMMENT ON COLUMN "infra_config"."visible" IS '
 是否前端可见。
';
