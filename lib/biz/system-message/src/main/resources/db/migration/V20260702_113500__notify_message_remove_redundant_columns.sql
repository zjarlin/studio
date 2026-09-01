UPDATE "system_notify_message"
SET "content" = COALESCE("content", "template_content"),
    "params" = COALESCE("params", "template_params")
WHERE "content" IS NULL
   OR "params" IS NULL;

ALTER TABLE "system_notify_message" DROP COLUMN IF EXISTS "user_type";
ALTER TABLE "system_notify_message" DROP COLUMN IF EXISTS "template_code";
ALTER TABLE "system_notify_message" DROP COLUMN IF EXISTS "template_type";
ALTER TABLE "system_notify_message" DROP COLUMN IF EXISTS "template_nickname";
ALTER TABLE "system_notify_message" DROP COLUMN IF EXISTS "template_content";
ALTER TABLE "system_notify_message" DROP COLUMN IF EXISTS "template_params";
