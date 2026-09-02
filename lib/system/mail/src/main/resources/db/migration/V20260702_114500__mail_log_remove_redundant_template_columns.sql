ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "title" VARCHAR(255);
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "content" VARCHAR(255);
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "params" JSONB;

UPDATE "system_mail_log"
SET "title" = COALESCE("title", "template_title"),
    "content" = COALESCE("content", "template_content"),
    "params" = COALESCE("params", "template_params")
WHERE "title" IS NULL
   OR "content" IS NULL
   OR "params" IS NULL;

ALTER TABLE "system_mail_log" DROP COLUMN IF EXISTS "template_code";
ALTER TABLE "system_mail_log" DROP COLUMN IF EXISTS "template_nickname";
ALTER TABLE "system_mail_log" DROP COLUMN IF EXISTS "template_title";
ALTER TABLE "system_mail_log" DROP COLUMN IF EXISTS "template_content";
ALTER TABLE "system_mail_log" DROP COLUMN IF EXISTS "template_params";
