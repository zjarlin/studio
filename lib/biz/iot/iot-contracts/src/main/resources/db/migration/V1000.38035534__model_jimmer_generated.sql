CREATE TABLE IF NOT EXISTS "iot_project" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "status" INTEGER NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "description" VARCHAR(255),
  PRIMARY KEY ("id")
);
ALTER TABLE "iot_project" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_project" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_project" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_project" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_project" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_project" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_project" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_project" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_project" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_project" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_project" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_project" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_project" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "iot_project" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "iot_project" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "iot_project" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_project" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255) DEFAULT '';
UPDATE "iot_project" SET "name" = '' WHERE "name" IS NULL;
ALTER TABLE "iot_project" ALTER COLUMN "name" SET NOT NULL;
ALTER TABLE "iot_project" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "iot_project" ADD COLUMN IF NOT EXISTS "description" VARCHAR(255);
ALTER TABLE "iot_project" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_project" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_project" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_project" ALTER COLUMN "description" DROP NOT NULL;
COMMENT ON TABLE "iot_project" IS '
 项目管理。
';
COMMENT ON COLUMN "iot_project"."name" IS '
 项目名称。
';
COMMENT ON COLUMN "iot_project"."description" IS '
 项目描述。
';
