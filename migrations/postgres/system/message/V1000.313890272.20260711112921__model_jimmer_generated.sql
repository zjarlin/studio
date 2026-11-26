ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "end_time" TIMESTAMP;
ALTER TABLE "system_user_message" ADD COLUMN IF NOT EXISTS "start_time" TIMESTAMP;
COMMENT ON COLUMN "system_user_message"."end_time" IS '
 公告生效结束时间（冗余自 NoticeDO）。
';
COMMENT ON COLUMN "system_user_message"."start_time" IS '
 公告生效开始时间（冗余自 NoticeDO）。
';
