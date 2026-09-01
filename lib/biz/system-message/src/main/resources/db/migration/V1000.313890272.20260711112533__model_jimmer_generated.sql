ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "publisher_dept" VARCHAR(255);
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "source_name" VARCHAR(255);
COMMENT ON COLUMN "system_notice"."publisher_dept" IS '
 发布部门。
';
COMMENT ON COLUMN "system_notice"."source_name" IS '
 来源名称。
';
