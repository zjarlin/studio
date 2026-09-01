ALTER TABLE "system_notice" ADD COLUMN IF NOT EXISTS "published_time" TIMESTAMP;
COMMENT ON COLUMN "system_notice"."published_time" IS '
 发布时间。
';
