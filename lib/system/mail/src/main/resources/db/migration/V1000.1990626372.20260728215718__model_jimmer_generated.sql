ALTER TABLE "system_mail_account" ALTER COLUMN "host" DROP DEFAULT;
ALTER TABLE "system_mail_account"
  ALTER COLUMN "host" TYPE TEXT
  USING "host"::TEXT;
ALTER TABLE "system_mail_account" ALTER COLUMN "mail" DROP DEFAULT;
ALTER TABLE "system_mail_account"
  ALTER COLUMN "mail" TYPE TEXT
  USING "mail"::TEXT;
ALTER TABLE "system_mail_account" ALTER COLUMN "password" DROP DEFAULT;
ALTER TABLE "system_mail_account"
  ALTER COLUMN "password" TYPE TEXT
  USING "password"::TEXT;
ALTER TABLE "system_mail_account" ALTER COLUMN "username" DROP DEFAULT;
ALTER TABLE "system_mail_account"
  ALTER COLUMN "username" TYPE TEXT
  USING "username"::TEXT;
ALTER TABLE "system_mail_log" ALTER COLUMN "content" DROP DEFAULT;
ALTER TABLE "system_mail_log"
  ALTER COLUMN "content" TYPE TEXT
  USING "content"::TEXT;
ALTER TABLE "system_mail_log" ALTER COLUMN "from_mail" DROP DEFAULT;
ALTER TABLE "system_mail_log"
  ALTER COLUMN "from_mail" TYPE TEXT
  USING "from_mail"::TEXT;
ALTER TABLE "system_mail_log" ALTER COLUMN "send_exception" DROP DEFAULT;
ALTER TABLE "system_mail_log"
  ALTER COLUMN "send_exception" TYPE TEXT
  USING "send_exception"::TEXT;
ALTER TABLE "system_mail_log" ALTER COLUMN "send_message_id" DROP DEFAULT;
ALTER TABLE "system_mail_log"
  ALTER COLUMN "send_message_id" TYPE TEXT
  USING "send_message_id"::TEXT;
ALTER TABLE "system_mail_log" ALTER COLUMN "title" DROP DEFAULT;
ALTER TABLE "system_mail_log"
  ALTER COLUMN "title" TYPE TEXT
  USING "title"::TEXT;
ALTER TABLE "system_mail_template" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_mail_template"
  ALTER COLUMN "code" TYPE TEXT
  USING "code"::TEXT;
ALTER TABLE "system_mail_template" ALTER COLUMN "content" DROP DEFAULT;
ALTER TABLE "system_mail_template"
  ALTER COLUMN "content" TYPE TEXT
  USING "content"::TEXT;
ALTER TABLE "system_mail_template" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_mail_template"
  ALTER COLUMN "name" TYPE TEXT
  USING "name"::TEXT;
ALTER TABLE "system_mail_template" ALTER COLUMN "nickname" DROP DEFAULT;
ALTER TABLE "system_mail_template"
  ALTER COLUMN "nickname" TYPE TEXT
  USING "nickname"::TEXT;
ALTER TABLE "system_mail_template" ALTER COLUMN "remark" DROP DEFAULT;
ALTER TABLE "system_mail_template"
  ALTER COLUMN "remark" TYPE TEXT
  USING "remark"::TEXT;
ALTER TABLE "system_mail_template" ALTER COLUMN "title" DROP DEFAULT;
ALTER TABLE "system_mail_template"
  ALTER COLUMN "title" TYPE TEXT
  USING "title"::TEXT;
