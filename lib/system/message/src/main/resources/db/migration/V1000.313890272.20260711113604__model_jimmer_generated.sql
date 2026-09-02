ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "notice_id" BIGINT;
COMMENT ON COLUMN "system_user_message"."notice_id" IS '
 关联的通知公告（仅 source_type=notice 时有效）。
';
COMMENT ON COLUMN "system_user_message"."source_id" IS '
 来源业务编号。
';
COMMENT ON COLUMN "system_user_message"."source_type" IS '
 来源业务类型。
';
