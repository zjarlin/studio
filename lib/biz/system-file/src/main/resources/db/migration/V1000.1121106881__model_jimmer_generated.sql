CREATE TABLE IF NOT EXISTS "infra_file" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "name" VARCHAR(255),
  "config_id" BIGINT,
  "path" VARCHAR(255) NOT NULL,
  "url" VARCHAR(255) NOT NULL,
  "type" VARCHAR(255),
  "size" INTEGER NOT NULL,
  PRIMARY KEY ("id")
);
ALTER TABLE "infra_file" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "infra_file" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "infra_file" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "infra_file" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "infra_file" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "infra_file" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "infra_file" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "infra_file" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "infra_file" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);
ALTER TABLE "infra_file" ADD COLUMN IF NOT EXISTS "config_id" BIGINT;
ALTER TABLE "infra_file" ADD COLUMN IF NOT EXISTS "path" VARCHAR(255) DEFAULT '';
UPDATE "infra_file" SET "path" = '' WHERE "path" IS NULL;
ALTER TABLE "infra_file" ALTER COLUMN "path" SET NOT NULL;
ALTER TABLE "infra_file" ALTER COLUMN "path" DROP DEFAULT;
ALTER TABLE "infra_file" ADD COLUMN IF NOT EXISTS "url" VARCHAR(255) DEFAULT '';
UPDATE "infra_file" SET "url" = '' WHERE "url" IS NULL;
ALTER TABLE "infra_file" ALTER COLUMN "url" SET NOT NULL;
ALTER TABLE "infra_file" ALTER COLUMN "url" DROP DEFAULT;
ALTER TABLE "infra_file" ADD COLUMN IF NOT EXISTS "type" VARCHAR(255);
ALTER TABLE "infra_file" ADD COLUMN IF NOT EXISTS "size" INTEGER DEFAULT 0;
UPDATE "infra_file" SET "size" = 0 WHERE "size" IS NULL;
ALTER TABLE "infra_file" ALTER COLUMN "size" SET NOT NULL;
ALTER TABLE "infra_file" ALTER COLUMN "size" DROP DEFAULT;
ALTER TABLE "infra_file" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "infra_file" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "infra_file" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "infra_file" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "infra_file" ALTER COLUMN "config_id" DROP NOT NULL;
ALTER TABLE "infra_file" ALTER COLUMN "type" DROP NOT NULL;
COMMENT ON TABLE "infra_file" IS '
 系统文件。

 文件领域统一使用这一个 Jimmer 实体；文件记录字段映射 infra_file，
 存储配置和数据库内容作为按需装载字段承载。
';
COMMENT ON COLUMN "infra_file"."config_id" IS '
 文件配置编号。
';
COMMENT ON COLUMN "infra_file"."path" IS '
 文件路径。
';
COMMENT ON COLUMN "infra_file"."url" IS '
 文件访问地址。
';
COMMENT ON COLUMN "infra_file"."type" IS '
 文件 MIME 类型。
';
COMMENT ON COLUMN "infra_file"."size" IS '
 文件大小。
';
