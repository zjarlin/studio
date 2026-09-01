ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "content" VARCHAR(255);
ALTER TABLE "system_notify_message" ADD COLUMN IF NOT EXISTS "params" JSONB;
ALTER TABLE "system_notify_message" ALTER COLUMN "user_id" DROP NOT NULL;
COMMENT ON COLUMN "system_notify_message"."content" IS '
 消息内容。
';
COMMENT ON COLUMN "system_notify_message"."params" IS '
 消息参数。
';
COMMENT ON COLUMN "system_notify_message"."user_id" IS '
 接收用户。
';
