-- 推送人的手机号/邮箱改为选填：业务约束变成「至少填写一项」，
-- 由 PushRecipientMutationImpl 在写入前校验，而不是靠两列同时 NOT NULL。
-- 元数据侧对应 V20261112_090000__relax_push_recipient_contact.sql（lowcode-metadata）。
ALTER TABLE "iot_push_recipient" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "iot_push_recipient" ALTER COLUMN "mobile" DROP NOT NULL;

COMMENT ON COLUMN "iot_push_recipient"."email" IS '邮箱（与手机号至少一项非空）';
COMMENT ON COLUMN "iot_push_recipient"."mobile" IS '手机号（与邮箱至少一项非空）';
