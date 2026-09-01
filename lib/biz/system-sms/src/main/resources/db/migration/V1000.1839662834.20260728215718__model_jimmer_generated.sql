ALTER TABLE "system_sms_channel" ALTER COLUMN "api_key" DROP DEFAULT;
ALTER TABLE "system_sms_channel"
  ALTER COLUMN "api_key" TYPE TEXT
  USING "api_key"::TEXT;
ALTER TABLE "system_sms_channel" ALTER COLUMN "api_secret" DROP DEFAULT;
ALTER TABLE "system_sms_channel"
  ALTER COLUMN "api_secret" TYPE TEXT
  USING "api_secret"::TEXT;
ALTER TABLE "system_sms_channel" ALTER COLUMN "callback_url" DROP DEFAULT;
ALTER TABLE "system_sms_channel"
  ALTER COLUMN "callback_url" TYPE TEXT
  USING "callback_url"::TEXT;
ALTER TABLE "system_sms_channel" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_sms_channel"
  ALTER COLUMN "code" TYPE TEXT
  USING "code"::TEXT;
ALTER TABLE "system_sms_channel" ALTER COLUMN "remark" DROP DEFAULT;
ALTER TABLE "system_sms_channel"
  ALTER COLUMN "remark" TYPE TEXT
  USING "remark"::TEXT;
ALTER TABLE "system_sms_channel" ALTER COLUMN "signature" DROP DEFAULT;
ALTER TABLE "system_sms_channel"
  ALTER COLUMN "signature" TYPE TEXT
  USING "signature"::TEXT;
ALTER TABLE "system_sms_code" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_sms_code"
  ALTER COLUMN "code" TYPE TEXT
  USING "code"::TEXT;
ALTER TABLE "system_sms_code" ALTER COLUMN "create_ip" DROP DEFAULT;
ALTER TABLE "system_sms_code"
  ALTER COLUMN "create_ip" TYPE TEXT
  USING "create_ip"::TEXT;
ALTER TABLE "system_sms_code" ALTER COLUMN "mobile" DROP DEFAULT;
ALTER TABLE "system_sms_code"
  ALTER COLUMN "mobile" TYPE TEXT
  USING "mobile"::TEXT;
ALTER TABLE "system_sms_code" ALTER COLUMN "used_ip" DROP DEFAULT;
ALTER TABLE "system_sms_code"
  ALTER COLUMN "used_ip" TYPE TEXT
  USING "used_ip"::TEXT;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_receive_code" DROP DEFAULT;
ALTER TABLE "system_sms_log"
  ALTER COLUMN "api_receive_code" TYPE TEXT
  USING "api_receive_code"::TEXT;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_receive_msg" DROP DEFAULT;
ALTER TABLE "system_sms_log"
  ALTER COLUMN "api_receive_msg" TYPE TEXT
  USING "api_receive_msg"::TEXT;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_request_id" DROP DEFAULT;
ALTER TABLE "system_sms_log"
  ALTER COLUMN "api_request_id" TYPE TEXT
  USING "api_request_id"::TEXT;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_send_code" DROP DEFAULT;
ALTER TABLE "system_sms_log"
  ALTER COLUMN "api_send_code" TYPE TEXT
  USING "api_send_code"::TEXT;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_send_msg" DROP DEFAULT;
ALTER TABLE "system_sms_log"
  ALTER COLUMN "api_send_msg" TYPE TEXT
  USING "api_send_msg"::TEXT;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_serial_no" DROP DEFAULT;
ALTER TABLE "system_sms_log"
  ALTER COLUMN "api_serial_no" TYPE TEXT
  USING "api_serial_no"::TEXT;
ALTER TABLE "system_sms_log" ALTER COLUMN "api_template_id" DROP DEFAULT;
ALTER TABLE "system_sms_log"
  ALTER COLUMN "api_template_id" TYPE TEXT
  USING "api_template_id"::TEXT;
ALTER TABLE "system_sms_log" ALTER COLUMN "channel_code" DROP DEFAULT;
ALTER TABLE "system_sms_log"
  ALTER COLUMN "channel_code" TYPE TEXT
  USING "channel_code"::TEXT;
ALTER TABLE "system_sms_log" ALTER COLUMN "mobile" DROP DEFAULT;
ALTER TABLE "system_sms_log"
  ALTER COLUMN "mobile" TYPE TEXT
  USING "mobile"::TEXT;
ALTER TABLE "system_sms_log" ALTER COLUMN "template_code" DROP DEFAULT;
ALTER TABLE "system_sms_log"
  ALTER COLUMN "template_code" TYPE TEXT
  USING "template_code"::TEXT;
ALTER TABLE "system_sms_log" ALTER COLUMN "template_content" DROP DEFAULT;
ALTER TABLE "system_sms_log"
  ALTER COLUMN "template_content" TYPE TEXT
  USING "template_content"::TEXT;
ALTER TABLE "system_sms_template" ALTER COLUMN "api_template_id" DROP DEFAULT;
ALTER TABLE "system_sms_template"
  ALTER COLUMN "api_template_id" TYPE TEXT
  USING "api_template_id"::TEXT;
ALTER TABLE "system_sms_template" ALTER COLUMN "code" DROP DEFAULT;
ALTER TABLE "system_sms_template"
  ALTER COLUMN "code" TYPE TEXT
  USING "code"::TEXT;
ALTER TABLE "system_sms_template" ALTER COLUMN "content" DROP DEFAULT;
ALTER TABLE "system_sms_template"
  ALTER COLUMN "content" TYPE TEXT
  USING "content"::TEXT;
ALTER TABLE "system_sms_template" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_sms_template"
  ALTER COLUMN "name" TYPE TEXT
  USING "name"::TEXT;
ALTER TABLE "system_sms_template" ALTER COLUMN "remark" DROP DEFAULT;
ALTER TABLE "system_sms_template"
  ALTER COLUMN "remark" TYPE TEXT
  USING "remark"::TEXT;
