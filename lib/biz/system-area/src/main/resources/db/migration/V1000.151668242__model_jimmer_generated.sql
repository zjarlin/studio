CREATE TABLE IF NOT EXISTS "system_area" (
  "name" VARCHAR(255),
  "parent_id" INTEGER,
  "id" INTEGER NOT NULL,
  "type" INTEGER NOT NULL,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_area" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);
ALTER TABLE "system_area" ADD COLUMN IF NOT EXISTS "parent_id" INTEGER;
ALTER TABLE "system_area" ADD COLUMN IF NOT EXISTS "id" INTEGER NOT NULL;
ALTER TABLE "system_area" ADD COLUMN IF NOT EXISTS "type" INTEGER DEFAULT 0;
UPDATE "system_area" SET "type" = 0 WHERE "type" IS NULL;
ALTER TABLE "system_area" ALTER COLUMN "type" SET NOT NULL;
ALTER TABLE "system_area" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "system_area" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "system_area" ALTER COLUMN "parent_id" DROP NOT NULL;
COMMENT ON TABLE "system_area" IS '
 行政区域。
';
COMMENT ON COLUMN "system_area"."id" IS '
 区域编码。
';
COMMENT ON COLUMN "system_area"."type" IS '
 区域类型。
';
