CREATE TABLE IF NOT EXISTS "system_dict_data" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "remark" VARCHAR(255),
  "sort" INTEGER,
  "status" INTEGER NOT NULL,
  "deleted" INTEGER NOT NULL,
  "label" VARCHAR(255) NOT NULL,
  "value" VARCHAR(255) NOT NULL,
  "dict_type" VARCHAR(255) NOT NULL,
  "color_type" VARCHAR(255),
  "css_class" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_dict_type" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "remark" VARCHAR(255),
  "name" VARCHAR(255) NOT NULL,
  "type" VARCHAR(255) NOT NULL,
  "status" INTEGER NOT NULL,
  "deleted_time" TIMESTAMP,
  "deleted" INTEGER NOT NULL,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_dict_data" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "sort" INTEGER;
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_dict_data" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "system_dict_data" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "label" VARCHAR(255) DEFAULT '';
UPDATE "system_dict_data" SET "label" = '' WHERE "label" IS NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "label" SET NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "label" DROP DEFAULT;
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "value" VARCHAR(255) DEFAULT '';
UPDATE "system_dict_data" SET "value" = '' WHERE "value" IS NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "value" SET NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "value" DROP DEFAULT;
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "dict_type" VARCHAR(255) DEFAULT '';
UPDATE "system_dict_data" SET "dict_type" = '' WHERE "dict_type" IS NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "dict_type" SET NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "dict_type" DROP DEFAULT;
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "color_type" VARCHAR(255);
ALTER TABLE "system_dict_data" ADD COLUMN IF NOT EXISTS "css_class" VARCHAR(255);
ALTER TABLE "system_dict_data" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "sort" DROP NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "color_type" DROP NOT NULL;
ALTER TABLE "system_dict_data" ALTER COLUMN "css_class" DROP NOT NULL;
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_dict_type" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255) DEFAULT '';
UPDATE "system_dict_type" SET "name" = '' WHERE "name" IS NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "name" SET NOT NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "type" VARCHAR(255) DEFAULT '';
UPDATE "system_dict_type" SET "type" = '' WHERE "type" IS NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "type" SET NOT NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_dict_type" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "deleted_time" TIMESTAMP;
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "system_dict_type" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "system_dict_type" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "system_dict_type" ALTER COLUMN "deleted_time" DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "uk_system_dict_data_dict_value" ON "system_dict_data" ("value", "dict_type");
CREATE UNIQUE INDEX IF NOT EXISTS "uk_system_dict_type_name_deleted" ON "system_dict_type" ("name", "deleted_time");
CREATE UNIQUE INDEX IF NOT EXISTS "uk_system_dict_type_type_deleted" ON "system_dict_type" ("type");
COMMENT ON TABLE "system_dict_data" IS '
 字典数据。
';
COMMENT ON COLUMN "system_dict_data"."label" IS '
 字典标签。
';
COMMENT ON COLUMN "system_dict_data"."value" IS '
 字典值。
';
COMMENT ON COLUMN "system_dict_data"."dict_type" IS '
 字典类型。
';
COMMENT ON COLUMN "system_dict_data"."color_type" IS '
 颜色类型。
';
COMMENT ON COLUMN "system_dict_data"."css_class" IS '
 CSS 样式。
';
COMMENT ON TABLE "system_dict_type" IS '
 字典类型。
';
COMMENT ON COLUMN "system_dict_type"."name" IS '
 字典名称。
';
COMMENT ON COLUMN "system_dict_type"."type" IS '
 字典类型。
';
COMMENT ON COLUMN "system_dict_type"."status" IS '
 状态。
';
COMMENT ON COLUMN "system_dict_type"."deleted_time" IS '
 删除时间，用于兼容旧唯一索引。
';
COMMENT ON COLUMN "system_dict_type"."deleted" IS '
 逻辑删除标记。
';
