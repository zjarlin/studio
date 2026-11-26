ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "source_id" BIGINT;
COMMENT ON COLUMN "system_user_message"."source_id" IS '
 来源业务编号。
';
