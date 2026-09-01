CREATE TABLE IF NOT EXISTS "infra_api_access_log" (
  "tenant_id" BIGINT,
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "creator" VARCHAR(255),
  "updater" VARCHAR(255),
  "deleted" BOOLEAN NOT NULL,
  "trace_id" VARCHAR(255),
  "user_id" BIGINT,
  "user_type" INTEGER,
  "application_name" VARCHAR(255) NOT NULL,
  "request_method" VARCHAR(255) NOT NULL,
  "request_url" VARCHAR(255) NOT NULL,
  "request_params" VARCHAR(255),
  "response_body" VARCHAR(255),
  "user_ip" VARCHAR(255) NOT NULL,
  "user_agent" VARCHAR(255) NOT NULL,
  "operate_module" VARCHAR(255),
  "operate_name" VARCHAR(255),
  "operate_type" INTEGER,
  "begin_time" TIMESTAMP NOT NULL,
  "end_time" TIMESTAMP NOT NULL,
  "duration" INTEGER NOT NULL,
  "result_code" INTEGER NOT NULL,
  "result_msg" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "infra_api_error_log" (
  "tenant_id" BIGINT,
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "creator" VARCHAR(255),
  "updater" VARCHAR(255),
  "deleted" BOOLEAN NOT NULL,
  "trace_id" VARCHAR(255),
  "user_id" BIGINT,
  "user_type" INTEGER,
  "application_name" VARCHAR(255) NOT NULL,
  "request_method" VARCHAR(255) NOT NULL,
  "request_url" VARCHAR(255) NOT NULL,
  "request_params" VARCHAR(255) NOT NULL,
  "user_ip" VARCHAR(255) NOT NULL,
  "user_agent" VARCHAR(255) NOT NULL,
  "exception_time" TIMESTAMP NOT NULL,
  "exception_name" VARCHAR(255) NOT NULL,
  "exception_message" VARCHAR(255) NOT NULL,
  "exception_root_cause_message" VARCHAR(255) NOT NULL,
  "exception_stack_trace" VARCHAR(255) NOT NULL,
  "exception_class_name" VARCHAR(255) NOT NULL,
  "exception_file_name" VARCHAR(255) NOT NULL,
  "exception_method_name" VARCHAR(255) NOT NULL,
  "exception_line_number" INTEGER NOT NULL,
  "process_status" INTEGER NOT NULL,
  "process_time" TIMESTAMP,
  "process_user_id" BIGINT,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_login_log" (
  "tenant_id" BIGINT,
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "creator" VARCHAR(255),
  "updater" VARCHAR(255),
  "deleted" BOOLEAN NOT NULL,
  "log_type" INTEGER NOT NULL,
  "trace_id" VARCHAR(255),
  "user_id" BIGINT,
  "user_type" INTEGER NOT NULL,
  "username" VARCHAR(255),
  "result" INTEGER NOT NULL,
  "user_ip" VARCHAR(255) NOT NULL,
  "user_agent" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "system_operate_log" (
  "tenant_id" BIGINT,
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "creator" VARCHAR(255),
  "updater" VARCHAR(255),
  "deleted" BOOLEAN NOT NULL,
  "trace_id" VARCHAR(255),
  "user_id" BIGINT NOT NULL,
  "user_type" INTEGER NOT NULL,
  "type" VARCHAR(255) NOT NULL,
  "sub_type" VARCHAR(255) NOT NULL,
  "biz_id" BIGINT NOT NULL,
  "action" VARCHAR(255) NOT NULL,
  "extra" VARCHAR(255),
  "request_method" VARCHAR(255),
  "request_url" VARCHAR(255),
  "user_ip" VARCHAR(255),
  "user_agent" VARCHAR(255),
  PRIMARY KEY ("id")
);
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "infra_api_access_log" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "creator" VARCHAR(255);
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "updater" VARCHAR(255);
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "deleted" BOOLEAN DEFAULT FALSE;
UPDATE "infra_api_access_log" SET "deleted" = FALSE WHERE "deleted" IS NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "trace_id" VARCHAR(255);
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "user_id" BIGINT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "user_type" INTEGER;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "application_name" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_access_log" SET "application_name" = '' WHERE "application_name" IS NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "application_name" SET NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "application_name" DROP DEFAULT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "request_method" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_access_log" SET "request_method" = '' WHERE "request_method" IS NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "request_method" SET NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "request_method" DROP DEFAULT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "request_url" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_access_log" SET "request_url" = '' WHERE "request_url" IS NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "request_url" SET NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "request_url" DROP DEFAULT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "request_params" VARCHAR(255);
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "response_body" VARCHAR(255);
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "user_ip" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_access_log" SET "user_ip" = '' WHERE "user_ip" IS NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "user_ip" SET NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "user_ip" DROP DEFAULT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "user_agent" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_access_log" SET "user_agent" = '' WHERE "user_agent" IS NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "user_agent" SET NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "user_agent" DROP DEFAULT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "operate_module" VARCHAR(255);
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "operate_name" VARCHAR(255);
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "operate_type" INTEGER;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "begin_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "infra_api_access_log" SET "begin_time" = CURRENT_TIMESTAMP WHERE "begin_time" IS NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "begin_time" SET NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "begin_time" DROP DEFAULT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "end_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "infra_api_access_log" SET "end_time" = CURRENT_TIMESTAMP WHERE "end_time" IS NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "end_time" SET NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "end_time" DROP DEFAULT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "duration" INTEGER DEFAULT 0;
UPDATE "infra_api_access_log" SET "duration" = 0 WHERE "duration" IS NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "duration" SET NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "duration" DROP DEFAULT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "result_code" INTEGER DEFAULT 0;
UPDATE "infra_api_access_log" SET "result_code" = 0 WHERE "result_code" IS NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "result_code" SET NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "result_code" DROP DEFAULT;
ALTER TABLE "infra_api_access_log" ADD COLUMN IF NOT EXISTS "result_msg" VARCHAR(255);
ALTER TABLE "infra_api_access_log" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "trace_id" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "user_id" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "user_type" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "request_params" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "response_body" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "operate_module" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "operate_name" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "operate_type" DROP NOT NULL;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "result_msg" DROP NOT NULL;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "infra_api_error_log" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "creator" VARCHAR(255);
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "updater" VARCHAR(255);
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "deleted" BOOLEAN DEFAULT FALSE;
UPDATE "infra_api_error_log" SET "deleted" = FALSE WHERE "deleted" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "trace_id" VARCHAR(255);
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "user_id" BIGINT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "user_type" INTEGER;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "application_name" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "application_name" = '' WHERE "application_name" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "application_name" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "application_name" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "request_method" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "request_method" = '' WHERE "request_method" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "request_method" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "request_method" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "request_url" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "request_url" = '' WHERE "request_url" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "request_url" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "request_url" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "request_params" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "request_params" = '' WHERE "request_params" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "request_params" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "request_params" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "user_ip" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "user_ip" = '' WHERE "user_ip" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "user_ip" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "user_ip" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "user_agent" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "user_agent" = '' WHERE "user_agent" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "user_agent" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "user_agent" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "exception_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "infra_api_error_log" SET "exception_time" = CURRENT_TIMESTAMP WHERE "exception_time" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_time" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_time" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "exception_name" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "exception_name" = '' WHERE "exception_name" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_name" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_name" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "exception_message" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "exception_message" = '' WHERE "exception_message" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_message" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_message" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "exception_root_cause_message" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "exception_root_cause_message" = '' WHERE "exception_root_cause_message" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_root_cause_message" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_root_cause_message" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "exception_stack_trace" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "exception_stack_trace" = '' WHERE "exception_stack_trace" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_stack_trace" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_stack_trace" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "exception_class_name" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "exception_class_name" = '' WHERE "exception_class_name" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_class_name" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_class_name" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "exception_file_name" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "exception_file_name" = '' WHERE "exception_file_name" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_file_name" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_file_name" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "exception_method_name" VARCHAR(255) DEFAULT '';
UPDATE "infra_api_error_log" SET "exception_method_name" = '' WHERE "exception_method_name" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_method_name" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_method_name" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "exception_line_number" INTEGER DEFAULT 0;
UPDATE "infra_api_error_log" SET "exception_line_number" = 0 WHERE "exception_line_number" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_line_number" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_line_number" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "process_status" INTEGER DEFAULT 0;
UPDATE "infra_api_error_log" SET "process_status" = 0 WHERE "process_status" IS NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "process_status" SET NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "process_status" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "process_time" TIMESTAMP;
ALTER TABLE "infra_api_error_log" ADD COLUMN IF NOT EXISTS "process_user_id" BIGINT;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "trace_id" DROP NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "user_id" DROP NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "user_type" DROP NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "process_time" DROP NOT NULL;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "process_user_id" DROP NOT NULL;
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_login_log" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "creator" VARCHAR(255);
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "updater" VARCHAR(255);
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "deleted" BOOLEAN DEFAULT FALSE;
UPDATE "system_login_log" SET "deleted" = FALSE WHERE "deleted" IS NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "log_type" INTEGER DEFAULT 0;
UPDATE "system_login_log" SET "log_type" = 0 WHERE "log_type" IS NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "log_type" SET NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "log_type" DROP DEFAULT;
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "trace_id" VARCHAR(255);
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "user_id" BIGINT;
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "user_type" INTEGER DEFAULT 0;
UPDATE "system_login_log" SET "user_type" = 0 WHERE "user_type" IS NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "user_type" SET NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "user_type" DROP DEFAULT;
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "username" VARCHAR(255);
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "result" INTEGER DEFAULT 0;
UPDATE "system_login_log" SET "result" = 0 WHERE "result" IS NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "result" SET NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "result" DROP DEFAULT;
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "user_ip" VARCHAR(255) DEFAULT '';
UPDATE "system_login_log" SET "user_ip" = '' WHERE "user_ip" IS NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "user_ip" SET NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "user_ip" DROP DEFAULT;
ALTER TABLE "system_login_log" ADD COLUMN IF NOT EXISTS "user_agent" VARCHAR(255);
ALTER TABLE "system_login_log" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "trace_id" DROP NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "user_id" DROP NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "username" DROP NOT NULL;
ALTER TABLE "system_login_log" ALTER COLUMN "user_agent" DROP NOT NULL;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "system_operate_log" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "creator" VARCHAR(255);
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "updater" VARCHAR(255);
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "deleted" BOOLEAN DEFAULT FALSE;
UPDATE "system_operate_log" SET "deleted" = FALSE WHERE "deleted" IS NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "trace_id" VARCHAR(255);
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "user_id" BIGINT DEFAULT 0;
UPDATE "system_operate_log" SET "user_id" = 0 WHERE "user_id" IS NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "user_id" SET NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "user_id" DROP DEFAULT;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "user_type" INTEGER DEFAULT 0;
UPDATE "system_operate_log" SET "user_type" = 0 WHERE "user_type" IS NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "user_type" SET NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "user_type" DROP DEFAULT;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "type" VARCHAR(255) DEFAULT '';
UPDATE "system_operate_log" SET "type" = '' WHERE "type" IS NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "type" SET NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "sub_type" VARCHAR(255) DEFAULT '';
UPDATE "system_operate_log" SET "sub_type" = '' WHERE "sub_type" IS NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "sub_type" SET NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "sub_type" DROP DEFAULT;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "biz_id" BIGINT DEFAULT 0;
UPDATE "system_operate_log" SET "biz_id" = 0 WHERE "biz_id" IS NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "biz_id" SET NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "biz_id" DROP DEFAULT;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "action" VARCHAR(255) DEFAULT '';
UPDATE "system_operate_log" SET "action" = '' WHERE "action" IS NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "action" SET NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "action" DROP DEFAULT;
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "extra" VARCHAR(255);
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "request_method" VARCHAR(255);
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "request_url" VARCHAR(255);
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "user_ip" VARCHAR(255);
ALTER TABLE "system_operate_log" ADD COLUMN IF NOT EXISTS "user_agent" VARCHAR(255);
ALTER TABLE "system_operate_log" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "trace_id" DROP NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "extra" DROP NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "request_method" DROP NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "request_url" DROP NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "user_ip" DROP NOT NULL;
ALTER TABLE "system_operate_log" ALTER COLUMN "user_agent" DROP NOT NULL;
COMMENT ON TABLE "infra_api_access_log" IS '
 API 访问日志。
';
COMMENT ON COLUMN "infra_api_access_log"."tenant_id" IS '
 租户编号。
';
COMMENT ON COLUMN "infra_api_access_log"."id" IS '
 编号。
';
COMMENT ON COLUMN "infra_api_access_log"."create_time" IS '
 创建时间。
';
COMMENT ON COLUMN "infra_api_access_log"."update_time" IS '
 更新时间。
';
COMMENT ON COLUMN "infra_api_access_log"."creator" IS '
 创建者。
';
COMMENT ON COLUMN "infra_api_access_log"."updater" IS '
 更新者。
';
COMMENT ON COLUMN "infra_api_access_log"."deleted" IS '
 删除状态。
';
COMMENT ON COLUMN "infra_api_access_log"."trace_id" IS '
 链路追踪编号。
';
COMMENT ON COLUMN "infra_api_access_log"."user_id" IS '
 用户编号。
';
COMMENT ON COLUMN "infra_api_access_log"."user_type" IS '
 用户类型。
';
COMMENT ON COLUMN "infra_api_access_log"."application_name" IS '
 应用名。
';
COMMENT ON COLUMN "infra_api_access_log"."request_method" IS '
 请求方法名。
';
COMMENT ON COLUMN "infra_api_access_log"."request_url" IS '
 请求地址。
';
COMMENT ON COLUMN "infra_api_access_log"."request_params" IS '
 请求参数。
';
COMMENT ON COLUMN "infra_api_access_log"."response_body" IS '
 响应结果。
';
COMMENT ON COLUMN "infra_api_access_log"."user_ip" IS '
 用户 IP。
';
COMMENT ON COLUMN "infra_api_access_log"."user_agent" IS '
 浏览器 UA。
';
COMMENT ON COLUMN "infra_api_access_log"."operate_module" IS '
 操作模块。
';
COMMENT ON COLUMN "infra_api_access_log"."operate_name" IS '
 操作名。
';
COMMENT ON COLUMN "infra_api_access_log"."operate_type" IS '
 操作分类。
';
COMMENT ON COLUMN "infra_api_access_log"."begin_time" IS '
 开始请求时间。
';
COMMENT ON COLUMN "infra_api_access_log"."end_time" IS '
 结束请求时间。
';
COMMENT ON COLUMN "infra_api_access_log"."duration" IS '
 执行时长。
';
COMMENT ON COLUMN "infra_api_access_log"."result_code" IS '
 结果码。
';
COMMENT ON COLUMN "infra_api_access_log"."result_msg" IS '
 结果提示。
';
COMMENT ON TABLE "infra_api_error_log" IS '
 API 错误日志。
';
COMMENT ON COLUMN "infra_api_error_log"."tenant_id" IS '
 租户编号。
';
COMMENT ON COLUMN "infra_api_error_log"."id" IS '
 编号。
';
COMMENT ON COLUMN "infra_api_error_log"."create_time" IS '
 创建时间。
';
COMMENT ON COLUMN "infra_api_error_log"."update_time" IS '
 更新时间。
';
COMMENT ON COLUMN "infra_api_error_log"."creator" IS '
 创建者。
';
COMMENT ON COLUMN "infra_api_error_log"."updater" IS '
 更新者。
';
COMMENT ON COLUMN "infra_api_error_log"."deleted" IS '
 删除状态。
';
COMMENT ON COLUMN "infra_api_error_log"."trace_id" IS '
 链路追踪编号。
';
COMMENT ON COLUMN "infra_api_error_log"."user_id" IS '
 用户编号。
';
COMMENT ON COLUMN "infra_api_error_log"."user_type" IS '
 用户类型。
';
COMMENT ON COLUMN "infra_api_error_log"."application_name" IS '
 应用名。
';
COMMENT ON COLUMN "infra_api_error_log"."request_method" IS '
 请求方法名。
';
COMMENT ON COLUMN "infra_api_error_log"."request_url" IS '
 请求地址。
';
COMMENT ON COLUMN "infra_api_error_log"."request_params" IS '
 请求参数。
';
COMMENT ON COLUMN "infra_api_error_log"."user_ip" IS '
 用户 IP。
';
COMMENT ON COLUMN "infra_api_error_log"."user_agent" IS '
 浏览器 UA。
';
COMMENT ON COLUMN "infra_api_error_log"."exception_time" IS '
 异常发生时间。
';
COMMENT ON COLUMN "infra_api_error_log"."exception_name" IS '
 异常名。
';
COMMENT ON COLUMN "infra_api_error_log"."exception_message" IS '
 异常消息。
';
COMMENT ON COLUMN "infra_api_error_log"."exception_root_cause_message" IS '
 异常根消息。
';
COMMENT ON COLUMN "infra_api_error_log"."exception_stack_trace" IS '
 异常栈轨迹。
';
COMMENT ON COLUMN "infra_api_error_log"."exception_class_name" IS '
 异常发生类名。
';
COMMENT ON COLUMN "infra_api_error_log"."exception_file_name" IS '
 异常发生文件。
';
COMMENT ON COLUMN "infra_api_error_log"."exception_method_name" IS '
 异常发生方法。
';
COMMENT ON COLUMN "infra_api_error_log"."exception_line_number" IS '
 异常发生行号。
';
COMMENT ON COLUMN "infra_api_error_log"."process_status" IS '
 处理状态。
';
COMMENT ON COLUMN "infra_api_error_log"."process_time" IS '
 处理时间。
';
COMMENT ON COLUMN "infra_api_error_log"."process_user_id" IS '
 处理用户编号。
';
COMMENT ON TABLE "system_login_log" IS '
 登录日志。
';
COMMENT ON COLUMN "system_login_log"."tenant_id" IS '
 租户编号。
';
COMMENT ON COLUMN "system_login_log"."id" IS '
 编号。
';
COMMENT ON COLUMN "system_login_log"."create_time" IS '
 创建时间。
';
COMMENT ON COLUMN "system_login_log"."update_time" IS '
 更新时间。
';
COMMENT ON COLUMN "system_login_log"."creator" IS '
 创建者。
';
COMMENT ON COLUMN "system_login_log"."updater" IS '
 更新者。
';
COMMENT ON COLUMN "system_login_log"."deleted" IS '
 删除状态。
';
COMMENT ON COLUMN "system_login_log"."log_type" IS '
 日志类型。
';
COMMENT ON COLUMN "system_login_log"."trace_id" IS '
 链路追踪编号。
';
COMMENT ON COLUMN "system_login_log"."user_id" IS '
 用户编号。
';
COMMENT ON COLUMN "system_login_log"."user_type" IS '
 用户类型。
';
COMMENT ON COLUMN "system_login_log"."username" IS '
 用户账号。
';
COMMENT ON COLUMN "system_login_log"."result" IS '
 登录结果。
';
COMMENT ON COLUMN "system_login_log"."user_ip" IS '
 用户 IP。
';
COMMENT ON COLUMN "system_login_log"."user_agent" IS '
 浏览器 UA。
';
COMMENT ON TABLE "system_operate_log" IS '
 操作日志。
';
COMMENT ON COLUMN "system_operate_log"."tenant_id" IS '
 租户编号。
';
COMMENT ON COLUMN "system_operate_log"."id" IS '
 编号。
';
COMMENT ON COLUMN "system_operate_log"."create_time" IS '
 创建时间。
';
COMMENT ON COLUMN "system_operate_log"."update_time" IS '
 更新时间。
';
COMMENT ON COLUMN "system_operate_log"."creator" IS '
 创建者。
';
COMMENT ON COLUMN "system_operate_log"."updater" IS '
 更新者。
';
COMMENT ON COLUMN "system_operate_log"."deleted" IS '
 删除状态。
';
COMMENT ON COLUMN "system_operate_log"."trace_id" IS '
 链路追踪编号。
';
COMMENT ON COLUMN "system_operate_log"."user_id" IS '
 用户编号。
';
COMMENT ON COLUMN "system_operate_log"."user_type" IS '
 用户类型。
';
COMMENT ON COLUMN "system_operate_log"."type" IS '
 操作模块类型。
';
COMMENT ON COLUMN "system_operate_log"."sub_type" IS '
 操作名。
';
COMMENT ON COLUMN "system_operate_log"."biz_id" IS '
 操作模块业务编号。
';
COMMENT ON COLUMN "system_operate_log"."action" IS '
 操作内容。
';
COMMENT ON COLUMN "system_operate_log"."extra" IS '
 拓展字段。
';
COMMENT ON COLUMN "system_operate_log"."request_method" IS '
 请求方法名。
';
COMMENT ON COLUMN "system_operate_log"."request_url" IS '
 请求地址。
';
COMMENT ON COLUMN "system_operate_log"."user_ip" IS '
 用户 IP。
';
COMMENT ON COLUMN "system_operate_log"."user_agent" IS '
 浏览器 UA。
';
