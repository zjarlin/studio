ALTER TABLE "system_notice" ALTER COLUMN "content" DROP DEFAULT;
ALTER TABLE "system_notice"
  ALTER COLUMN "content" TYPE TEXT
  USING "content"::TEXT;
ALTER TABLE "system_notice" ALTER COLUMN "level" DROP DEFAULT;
ALTER TABLE "system_notice"
  ALTER COLUMN "level" TYPE TEXT
  USING "level"::TEXT;
ALTER TABLE "system_notice" ALTER COLUMN "message_type" DROP DEFAULT;
ALTER TABLE "system_notice"
  ALTER COLUMN "message_type" TYPE TEXT
  USING "message_type"::TEXT;
ALTER TABLE "system_notice" ALTER COLUMN "publisher_dept" DROP DEFAULT;
ALTER TABLE "system_notice"
  ALTER COLUMN "publisher_dept" TYPE TEXT
  USING "publisher_dept"::TEXT;
ALTER TABLE "system_notice" ALTER COLUMN "title" DROP DEFAULT;
ALTER TABLE "system_notice"
  ALTER COLUMN "title" TYPE TEXT
  USING "title"::TEXT;
ALTER TABLE "system_notify_template" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_notify_template"
  ALTER COLUMN "code" TYPE TEXT
  USING "code"::TEXT;
ALTER TABLE "system_notify_template" ALTER COLUMN "content" DROP DEFAULT;
ALTER TABLE "system_notify_template"
  ALTER COLUMN "content" TYPE TEXT
  USING "content"::TEXT;
ALTER TABLE "system_notify_template" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_notify_template"
  ALTER COLUMN "name" TYPE TEXT
  USING "name"::TEXT;
ALTER TABLE "system_notify_template" ALTER COLUMN "remark" DROP DEFAULT;
ALTER TABLE "system_notify_template"
  ALTER COLUMN "remark" TYPE TEXT
  USING "remark"::TEXT;
ALTER TABLE "system_user_message" ALTER COLUMN "content" DROP DEFAULT;
ALTER TABLE "system_user_message"
  ALTER COLUMN "content" TYPE TEXT
  USING "content"::TEXT;
ALTER TABLE "system_user_message" ALTER COLUMN "title" DROP DEFAULT;
ALTER TABLE "system_user_message"
  ALTER COLUMN "title" TYPE TEXT
  USING "title"::TEXT;
ALTER TABLE "system_user_message" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "system_user_message"
  ALTER COLUMN "type" TYPE TEXT
  USING "type"::TEXT;
ALTER TABLE "system_user_message" ALTER COLUMN "urgent_status" DROP DEFAULT;
ALTER TABLE "system_user_message"
  ALTER COLUMN "urgent_status" TYPE TEXT
  USING "urgent_status"::TEXT;
