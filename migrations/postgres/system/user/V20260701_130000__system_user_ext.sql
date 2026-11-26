CREATE TABLE IF NOT EXISTS "system_user_ext" (
  "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "user_id" BIGINT,
  "attr_key" VARCHAR(255) NOT NULL,
  "attr_value" VARCHAR(1024),
  "comment" VARCHAR(255),
  PRIMARY KEY ("id")
);

ALTER TABLE "system_user_ext" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_user_ext" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_user_ext" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_user_ext" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_user_ext" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_user_ext" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_user_ext" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_user_ext" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_user_ext" ADD COLUMN IF NOT EXISTS "user_id" BIGINT;
ALTER TABLE "system_user_ext" ADD COLUMN IF NOT EXISTS "attr_key" VARCHAR(255) DEFAULT '';
UPDATE "system_user_ext" SET "attr_key" = '' WHERE "attr_key" IS NULL;
ALTER TABLE "system_user_ext" ALTER COLUMN "attr_key" SET NOT NULL;
ALTER TABLE "system_user_ext" ALTER COLUMN "attr_key" DROP DEFAULT;
ALTER TABLE "system_user_ext" ADD COLUMN IF NOT EXISTS "attr_value" VARCHAR(1024);
ALTER TABLE "system_user_ext" ADD COLUMN IF NOT EXISTS "comment" VARCHAR(255);
ALTER TABLE "system_user_ext" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_user_ext" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_user_ext" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_user_ext" ALTER COLUMN "user_id" DROP NOT NULL;
ALTER TABLE "system_user_ext" ALTER COLUMN "attr_value" DROP NOT NULL;
ALTER TABLE "system_user_ext" ALTER COLUMN "comment" DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uk_system_user_ext_user_key"
  ON "system_user_ext" ("user_id", "attr_key");

COMMENT ON TABLE "system_user_ext" IS '用户扩展属性。';
COMMENT ON COLUMN "system_user_ext"."user_id" IS '关联用户。';
COMMENT ON COLUMN "system_user_ext"."attr_key" IS '扩展属性键。';
COMMENT ON COLUMN "system_user_ext"."attr_value" IS '扩展属性值。';
COMMENT ON COLUMN "system_user_ext"."comment" IS '扩展属性说明。';
