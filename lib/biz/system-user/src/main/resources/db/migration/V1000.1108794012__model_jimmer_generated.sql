CREATE TABLE IF NOT EXISTS "system_menu" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "name" VARCHAR(255) NOT NULL,
  "permission" VARCHAR(255),
  "type" INTEGER NOT NULL,
  "sort" INTEGER NOT NULL,
  "parent_id" BIGINT,
  "path" VARCHAR(255),
  "icon" VARCHAR(255),
  "component" VARCHAR(255),
  "component_name" VARCHAR(255),
  "status" INTEGER NOT NULL,
  "visible" BOOLEAN,
  "keep_alive" BOOLEAN,
  "always_show" BOOLEAN,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_menu" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_menu" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255) DEFAULT '';
UPDATE "system_menu" SET "name" = '' WHERE "name" IS NULL;
ALTER TABLE "system_menu" ALTER COLUMN "name" SET NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "permission" VARCHAR(255);
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "type" INTEGER DEFAULT 0;
UPDATE "system_menu" SET "type" = 0 WHERE "type" IS NULL;
ALTER TABLE "system_menu" ALTER COLUMN "type" SET NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "sort" INTEGER DEFAULT 0;
UPDATE "system_menu" SET "sort" = 0 WHERE "sort" IS NULL;
ALTER TABLE "system_menu" ALTER COLUMN "sort" SET NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "sort" DROP DEFAULT;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "parent_id" BIGINT;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "path" VARCHAR(255);
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "icon" VARCHAR(255);
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "component" VARCHAR(255);
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "component_name" VARCHAR(255);
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_menu" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_menu" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "visible" BOOLEAN;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "keep_alive" BOOLEAN;
ALTER TABLE "system_menu" ADD COLUMN IF NOT EXISTS "always_show" BOOLEAN;
ALTER TABLE "system_menu" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "permission" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "parent_id" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "path" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "icon" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "component" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "component_name" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "visible" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "keep_alive" DROP NOT NULL;
ALTER TABLE "system_menu" ALTER COLUMN "always_show" DROP NOT NULL;
COMMENT ON TABLE "system_menu" IS '
 菜单。
';
COMMENT ON COLUMN "system_menu"."name" IS '
 菜单名称。
';
COMMENT ON COLUMN "system_menu"."permission" IS '
 权限标识。
';
COMMENT ON COLUMN "system_menu"."type" IS '
 菜单类型。
';
COMMENT ON COLUMN "system_menu"."sort" IS '
 显示顺序。
';
COMMENT ON COLUMN "system_menu"."parent_id" IS '
 父菜单。
';
COMMENT ON COLUMN "system_menu"."path" IS '
 路由地址。
';
COMMENT ON COLUMN "system_menu"."icon" IS '
 菜单图标。
';
COMMENT ON COLUMN "system_menu"."component" IS '
 组件路径。
';
COMMENT ON COLUMN "system_menu"."component_name" IS '
 组件名。
';
COMMENT ON COLUMN "system_menu"."status" IS '
 状态。
';
COMMENT ON COLUMN "system_menu"."visible" IS '
 是否可见。
';
COMMENT ON COLUMN "system_menu"."keep_alive" IS '
 是否缓存。
';
COMMENT ON COLUMN "system_menu"."always_show" IS '
 是否总是显示。
';
