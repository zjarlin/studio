ALTER TABLE "system_notice" DROP COLUMN IF EXISTS "published_time";
ALTER TABLE "system_notice" DROP COLUMN IF EXISTS "publisher_dept";
ALTER TABLE "system_notice" DROP COLUMN IF EXISTS "source_name";
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "end_time" TIMESTAMP;
ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "start_time" TIMESTAMP;
COMMENT ON COLUMN "system_notice"."end_time" IS '
 生效结束时间。
';
COMMENT ON COLUMN "system_notice"."start_time" IS '
 生效开始时间。
';
