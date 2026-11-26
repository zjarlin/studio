CREATE TABLE IF NOT EXISTS "system_sms_code" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "tenant_id" BIGINT,
  "mobile" VARCHAR(255) NOT NULL,
  "code" VARCHAR(255) NOT NULL,
  "create_ip" VARCHAR(255) NOT NULL,
  "scene" INTEGER NOT NULL,
  "today_index" INTEGER NOT NULL,
  "used" BOOLEAN NOT NULL,
  "used_time" TIMESTAMP,
  "used_ip" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_sms_channel" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "remark" VARCHAR(255),
  "status" INTEGER NOT NULL,
  "signature" VARCHAR(255) NOT NULL,
  "code" VARCHAR(255) NOT NULL,
  "api_key" VARCHAR(255),
  "api_secret" VARCHAR(255),
  "callback_url" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_sms_log" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "channel_id" BIGINT,
  "channel_code" VARCHAR(255),
  "template_id" BIGINT,
  "template_code" VARCHAR(255),
  "template_type" INTEGER,
  "template_content" VARCHAR(255),
  "template_params" JSONB,
  "api_template_id" VARCHAR(255),
  "mobile" VARCHAR(255),
  "user_id" BIGINT,
  "user_type" INTEGER,
  "send_status" INTEGER,
  "send_time" TIMESTAMP,
  "api_send_code" VARCHAR(255),
  "api_send_msg" VARCHAR(255),
  "api_request_id" VARCHAR(255),
  "api_serial_no" VARCHAR(255),
  "receive_status" INTEGER,
  "receive_time" TIMESTAMP,
  "api_receive_code" VARCHAR(255),
  "api_receive_msg" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_sms_template" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "remark" VARCHAR(255),
  "status" INTEGER NOT NULL,
  "type" INTEGER NOT NULL,
  "code" VARCHAR(255) NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "content" VARCHAR(255) NOT NULL,
  "params" JSONB,
  "api_template_id" VARCHAR(255),
  "channel_id" BIGINT,
  PRIMARY KEY ("id")
);
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_sms_code" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "mobile" VARCHAR(255) DEFAULT '';
UPDATE "system_sms_code" SET "mobile" = '' WHERE "mobile" IS NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "mobile" SET NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "mobile" DROP DEFAULT;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "code" VARCHAR(255) DEFAULT '';
UPDATE "system_sms_code" SET "code" = '' WHERE "code" IS NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "code" SET NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "create_ip" VARCHAR(255) DEFAULT '';
UPDATE "system_sms_code" SET "create_ip" = '' WHERE "create_ip" IS NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "create_ip" SET NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "create_ip" DROP DEFAULT;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "scene" INTEGER DEFAULT 0;
UPDATE "system_sms_code" SET "scene" = 0 WHERE "scene" IS NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "scene" SET NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "scene" DROP DEFAULT;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "today_index" INTEGER DEFAULT 0;
UPDATE "system_sms_code" SET "today_index" = 0 WHERE "today_index" IS NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "today_index" SET NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "today_index" DROP DEFAULT;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "used" BOOLEAN DEFAULT FALSE;
UPDATE "system_sms_code" SET "used" = FALSE WHERE "used" IS NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "used" SET NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "used" DROP DEFAULT;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "used_time" TIMESTAMP;
ALTER TABLE "system_sms_code" ADD COLUMN IF NOT EXISTS "used_ip" VARCHAR(255);
ALTER TABLE "system_sms_code" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "used_time" DROP NOT NULL;
ALTER TABLE "system_sms_code" ALTER COLUMN "used_ip" DROP NOT NULL;
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_sms_channel" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_sms_channel" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "signature" VARCHAR(255) DEFAULT '';
UPDATE "system_sms_channel" SET "signature" = '' WHERE "signature" IS NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "signature" SET NOT NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "signature" DROP DEFAULT;
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "code" VARCHAR(255) DEFAULT '';
UPDATE "system_sms_channel" SET "code" = '' WHERE "code" IS NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "code" SET NOT NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "api_key" VARCHAR(255);
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "api_secret" VARCHAR(255);
ALTER TABLE "system_sms_channel" ADD COLUMN IF NOT EXISTS "callback_url" VARCHAR(255);
ALTER TABLE "system_sms_channel" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "api_key" DROP NOT NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "api_secret" DROP NOT NULL;
ALTER TABLE "system_sms_channel" ALTER COLUMN "callback_url" DROP NOT NULL;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_sms_log" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "channel_id" BIGINT;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "channel_code" VARCHAR(255);
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "template_id" BIGINT;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "template_code" VARCHAR(255);
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "template_type" INTEGER;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "template_content" VARCHAR(255);
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "template_params" JSONB;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "api_template_id" VARCHAR(255);
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "mobile" VARCHAR(255);
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "user_id" BIGINT;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "user_type" INTEGER;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "send_status" INTEGER;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "send_time" TIMESTAMP;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "api_send_code" VARCHAR(255);
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "api_send_msg" VARCHAR(255);
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "api_request_id" VARCHAR(255);
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "api_serial_no" VARCHAR(255);
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "receive_status" INTEGER;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "receive_time" TIMESTAMP;
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "api_receive_code" VARCHAR(255);
ALTER TABLE "system_sms_log" ADD COLUMN IF NOT EXISTS "api_receive_msg" VARCHAR(255);
ALTER TABLE "system_sms_log" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "channel_id" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "channel_code" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "template_id" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "template_code" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "template_type" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "template_content" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "template_params" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_template_id" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "mobile" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "user_id" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "user_type" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "send_status" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "send_time" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_send_code" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_send_msg" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_request_id" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_serial_no" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "receive_status" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "receive_time" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_receive_code" DROP NOT NULL;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_receive_msg" DROP NOT NULL;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_sms_template" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "system_sms_template" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "type" INTEGER DEFAULT 0;
UPDATE "system_sms_template" SET "type" = 0 WHERE "type" IS NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "type" SET NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "code" VARCHAR(255) DEFAULT '';
UPDATE "system_sms_template" SET "code" = '' WHERE "code" IS NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "code" SET NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255) DEFAULT '';
UPDATE "system_sms_template" SET "name" = '' WHERE "name" IS NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "name" SET NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "content" VARCHAR(255) DEFAULT '';
UPDATE "system_sms_template" SET "content" = '' WHERE "content" IS NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "content" SET NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "content" DROP DEFAULT;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "params" JSONB;
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "api_template_id" VARCHAR(255);
ALTER TABLE "system_sms_template" ADD COLUMN IF NOT EXISTS "channel_id" BIGINT;
ALTER TABLE "system_sms_template" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "params" DROP NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "api_template_id" DROP NOT NULL;
ALTER TABLE "system_sms_template" ALTER COLUMN "channel_id" DROP NOT NULL;
COMMENT ON TABLE "system_sms_code" IS '
 手机验证码。
';
COMMENT ON COLUMN "system_sms_code"."mobile" IS '
 手机号。
';
COMMENT ON COLUMN "system_sms_code"."code" IS '
 验证码。
';
COMMENT ON COLUMN "system_sms_code"."create_ip" IS '
 创建 IP。
';
COMMENT ON COLUMN "system_sms_code"."scene" IS '
 发送场景。
';
COMMENT ON COLUMN "system_sms_code"."today_index" IS '
 今日发送的第几条。
';
COMMENT ON COLUMN "system_sms_code"."used" IS '
 是否使用。
';
COMMENT ON COLUMN "system_sms_code"."used_time" IS '
 使用时间。
';
COMMENT ON COLUMN "system_sms_code"."used_ip" IS '
 使用 IP。
';
COMMENT ON COLUMN "system_sms_channel"."signature" IS '
 短信签名。
';
COMMENT ON COLUMN "system_sms_channel"."code" IS '
 渠道编码。
';
COMMENT ON COLUMN "system_sms_channel"."api_key" IS '
 接口密钥。
';
COMMENT ON COLUMN "system_sms_channel"."api_secret" IS '
 接口密钥密文。
';
COMMENT ON COLUMN "system_sms_channel"."callback_url" IS '
 回调地址。
';
COMMENT ON TABLE "system_sms_log" IS '
 短信日志
 @author zjarlin
 @date 2026/06/29
 @constructor 创建[SmsLog]
';
COMMENT ON COLUMN "system_sms_log"."channel_id" IS '
 短信渠道。
';
COMMENT ON COLUMN "system_sms_log"."channel_code" IS '
 发送时渠道编码快照。
';
COMMENT ON COLUMN "system_sms_log"."template_id" IS '
 短信模板。
';
COMMENT ON COLUMN "system_sms_log"."template_code" IS '
 模板编码。
';
COMMENT ON COLUMN "system_sms_log"."template_type" IS '
 模板类型。
';
COMMENT ON COLUMN "system_sms_log"."template_content" IS '
 渲染后的模板内容。
';
COMMENT ON COLUMN "system_sms_log"."template_params" IS '
 模板参数。
';
COMMENT ON COLUMN "system_sms_log"."api_template_id" IS '
 供应商侧模板编号。
';
COMMENT ON COLUMN "system_sms_log"."mobile" IS '
 手机号。
';
COMMENT ON COLUMN "system_sms_log"."user_id" IS '
 用户编号。
';
COMMENT ON COLUMN "system_sms_log"."user_type" IS '
 用户类型。
';
COMMENT ON COLUMN "system_sms_log"."send_status" IS '
 发送状态。
';
COMMENT ON COLUMN "system_sms_log"."send_time" IS '
 发送时间。
';
COMMENT ON COLUMN "system_sms_log"."api_send_code" IS '
 供应商发送结果编码。
';
COMMENT ON COLUMN "system_sms_log"."api_send_msg" IS '
 供应商发送结果消息。
';
COMMENT ON COLUMN "system_sms_log"."api_request_id" IS '
 供应商请求编号。
';
COMMENT ON COLUMN "system_sms_log"."api_serial_no" IS '
 供应商序列号。
';
COMMENT ON COLUMN "system_sms_log"."receive_status" IS '
 接收状态。
';
COMMENT ON COLUMN "system_sms_log"."receive_time" IS '
 接收时间。
';
COMMENT ON COLUMN "system_sms_log"."api_receive_code" IS '
 供应商接收结果编码。
';
COMMENT ON COLUMN "system_sms_log"."api_receive_msg" IS '
 供应商接收结果消息。
';
COMMENT ON COLUMN "system_sms_template"."type" IS '
 短信类型。
';
COMMENT ON COLUMN "system_sms_template"."code" IS '
 模板编码。
';
COMMENT ON COLUMN "system_sms_template"."name" IS '
 模板名称。
';
COMMENT ON COLUMN "system_sms_template"."content" IS '
 模板内容。
';
COMMENT ON COLUMN "system_sms_template"."params" IS '
 模板参数。
';
COMMENT ON COLUMN "system_sms_template"."api_template_id" IS '
 供应商侧模板编号。
';
COMMENT ON COLUMN "system_sms_template"."channel_id" IS '
 短信渠道。
';
