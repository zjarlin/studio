CREATE TABLE IF NOT EXISTS "system_mail_account" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "mail" VARCHAR(255) NOT NULL,
  "username" VARCHAR(255),
  "password" VARCHAR(255),
  "host" VARCHAR(255) NOT NULL,
  "port" INTEGER NOT NULL,
  "ssl_enable" BOOLEAN,
  "starttls_enable" BOOLEAN,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_mail_log" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "user_id" BIGINT,
  "user_type" INTEGER,
  "to_mails" JSONB,
  "cc_mails" JSONB,
  "bcc_mails" JSONB,
  "account_id" BIGINT,
  "from_mail" VARCHAR(255),
  "template_id" BIGINT,
  "template_code" VARCHAR(255),
  "template_nickname" VARCHAR(255),
  "template_title" VARCHAR(255),
  "template_content" VARCHAR(255),
  "template_params" JSONB,
  "send_status" INTEGER,
  "send_time" TIMESTAMP,
  "send_message_id" VARCHAR(255),
  "send_exception" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_mail_template" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "remark" VARCHAR(255),
  "status" INTEGER NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "code" VARCHAR(255) NOT NULL,
  "account_id" BIGINT,
  "nickname" VARCHAR(255),
  "title" VARCHAR(255) NOT NULL,
  "content" VARCHAR(255) NOT NULL,
  "params" JSONB,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_mail_account" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "mail" VARCHAR(255) DEFAULT '';
UPDATE "system_mail_account" SET "mail" = '' WHERE "mail" IS NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "mail" SET NOT NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "mail" DROP DEFAULT;
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "username" VARCHAR(255);
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "password" VARCHAR(255);
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "host" VARCHAR(255) DEFAULT '';
UPDATE "system_mail_account" SET "host" = '' WHERE "host" IS NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "host" SET NOT NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "host" DROP DEFAULT;
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "port" INTEGER DEFAULT 0;
UPDATE "system_mail_account" SET "port" = 0 WHERE "port" IS NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "port" SET NOT NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "port" DROP DEFAULT;
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "ssl_enable" BOOLEAN;
ALTER TABLE "system_mail_account" ADD COLUMN IF NOT EXISTS "starttls_enable" BOOLEAN;
ALTER TABLE "system_mail_account" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "username" DROP NOT NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "password" DROP NOT NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "ssl_enable" DROP NOT NULL;
ALTER TABLE "system_mail_account" ALTER COLUMN "starttls_enable" DROP NOT NULL;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_mail_log" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "user_id" BIGINT;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "user_type" INTEGER;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "to_mails" JSONB;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "cc_mails" JSONB;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "bcc_mails" JSONB;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "account_id" BIGINT;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "from_mail" VARCHAR(255);
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "template_id" BIGINT;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "template_code" VARCHAR(255);
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "template_nickname" VARCHAR(255);
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "template_title" VARCHAR(255);
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "template_content" VARCHAR(255);
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "template_params" JSONB;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "send_status" INTEGER;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "send_time" TIMESTAMP;
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "send_message_id" VARCHAR(255);
ALTER TABLE "system_mail_log" ADD COLUMN IF NOT EXISTS "send_exception" VARCHAR(255);
ALTER TABLE "system_mail_log" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "user_id" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "user_type" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "to_mails" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "cc_mails" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "bcc_mails" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "account_id" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "from_mail" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "template_id" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "template_code" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "template_nickname" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "template_title" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "template_content" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "template_params" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "send_status" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "send_time" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "send_message_id" DROP NOT NULL;
ALTER TABLE "system_mail_log" ALTER COLUMN "send_exception" DROP NOT NULL;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_mail_template" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_mail_template" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255) DEFAULT '';
UPDATE "system_mail_template" SET "name" = '' WHERE "name" IS NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "name" SET NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "code" VARCHAR(255) DEFAULT '';
UPDATE "system_mail_template" SET "code" = '' WHERE "code" IS NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "code" SET NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "account_id" BIGINT;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "nickname" VARCHAR(255);
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "title" VARCHAR(255) DEFAULT '';
UPDATE "system_mail_template" SET "title" = '' WHERE "title" IS NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "title" SET NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "title" DROP DEFAULT;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "content" VARCHAR(255) DEFAULT '';
UPDATE "system_mail_template" SET "content" = '' WHERE "content" IS NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "content" SET NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "content" DROP DEFAULT;
ALTER TABLE "system_mail_template" ADD COLUMN IF NOT EXISTS "params" JSONB;
ALTER TABLE "system_mail_template" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "account_id" DROP NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "nickname" DROP NOT NULL;
ALTER TABLE "system_mail_template" ALTER COLUMN "params" DROP NOT NULL;
