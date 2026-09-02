ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "content" VARCHAR(255);
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "params" JSONB;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "title" VARCHAR(255);
COMMENT ON TABLE "system_mail_log" IS '
 邮件日志
 @author zjarlin
 @date 2026/07/02
 @constructor 创建[MailLog]
';
COMMENT ON TABLE "system_mail_template" IS '
 系统邮件模板
 @author zjarlin
 @date 2026/07/02
 @constructor 创建[MailTemplate]
';
