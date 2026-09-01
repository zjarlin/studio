CREATE TABLE IF NOT EXISTS "system_post" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "code" VARCHAR(255) NOT NULL,
  "name" VARCHAR(255),
  "sort" INTEGER,
  "remark" VARCHAR(255),
  "status" INTEGER NOT NULL,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_post" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_post" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_post" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_post" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_post" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_post" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_post" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_post" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_post" ADD COLUMN IF NOT EXISTS "code" VARCHAR(255) DEFAULT '';
UPDATE "system_post" SET "code" = '' WHERE "code" IS NULL;
ALTER TABLE "system_post" ALTER COLUMN "code" SET NOT NULL;
ALTER TABLE "system_post" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_post" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);
ALTER TABLE "system_post" ADD COLUMN IF NOT EXISTS "sort" INTEGER;
ALTER TABLE "system_post" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "system_post" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_post" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_post" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_post" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_post" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_post" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_post" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_post" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "system_post" ALTER COLUMN "sort" DROP NOT NULL;
ALTER TABLE "system_post" ALTER COLUMN "remark" DROP NOT NULL;
COMMENT ON TABLE "system_post" IS '
 岗位。
';
