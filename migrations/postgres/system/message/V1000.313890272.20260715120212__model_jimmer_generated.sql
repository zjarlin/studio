UPDATE "system_notice"
SET "message_type" = CASE "message_type"
    WHEN '1' THEN 'notice'
    WHEN '2' THEN 'announcement'
    ELSE "message_type"
END
WHERE "message_type" IN ('1', '2');

UPDATE "system_notify_template"
SET "code" = CASE
    WHEN "code" = 'iot_repair_task_status_changed' THEN 'repair'
    WHEN "type" = 10 THEN 'dispatch'
    WHEN "type" = 20 THEN 'maintenance'
    WHEN "type" = 30 THEN 'repair'
    ELSE "code"
END;

ALTER TABLE "system_notify_template" DROP COLUMN IF EXISTS "nickname";
ALTER TABLE "system_notify_template" DROP COLUMN IF EXISTS "type";
CREATE UNIQUE INDEX IF NOT EXISTS "uk_system_notify_template_code" ON "system_notify_template" ("code");
COMMENT ON COLUMN "system_notify_template"."code" IS '
 消息类型。
';
