ALTER TABLE "infra_api_access_log" ALTER COLUMN "application_name" DROP DEFAULT;
ALTER TABLE "infra_api_access_log"
  ALTER COLUMN "application_name" TYPE TEXT
  USING "application_name"::TEXT;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "operate_module" DROP DEFAULT;
ALTER TABLE "infra_api_access_log"
  ALTER COLUMN "operate_module" TYPE TEXT
  USING "operate_module"::TEXT;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "operate_name" DROP DEFAULT;
ALTER TABLE "infra_api_access_log"
  ALTER COLUMN "operate_name" TYPE TEXT
  USING "operate_name"::TEXT;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "request_method" DROP DEFAULT;
ALTER TABLE "infra_api_access_log"
  ALTER COLUMN "request_method" TYPE TEXT
  USING "request_method"::TEXT;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "request_params" DROP DEFAULT;
ALTER TABLE "infra_api_access_log"
  ALTER COLUMN "request_params" TYPE TEXT
  USING "request_params"::TEXT;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "request_url" DROP DEFAULT;
ALTER TABLE "infra_api_access_log"
  ALTER COLUMN "request_url" TYPE TEXT
  USING "request_url"::TEXT;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "response_body" DROP DEFAULT;
ALTER TABLE "infra_api_access_log"
  ALTER COLUMN "response_body" TYPE TEXT
  USING "response_body"::TEXT;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "result_msg" DROP DEFAULT;
ALTER TABLE "infra_api_access_log"
  ALTER COLUMN "result_msg" TYPE TEXT
  USING "result_msg"::TEXT;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "trace_id" DROP DEFAULT;
ALTER TABLE "infra_api_access_log"
  ALTER COLUMN "trace_id" TYPE TEXT
  USING "trace_id"::TEXT;
ALTER TABLE "infra_api_access_log" ALTER COLUMN "user_ip" DROP DEFAULT;
ALTER TABLE "infra_api_access_log"
  ALTER COLUMN "user_ip" TYPE TEXT
  USING "user_ip"::TEXT;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "application_name" DROP DEFAULT;
ALTER TABLE "infra_api_error_log"
  ALTER COLUMN "application_name" TYPE TEXT
  USING "application_name"::TEXT;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_class_name" DROP DEFAULT;
ALTER TABLE "infra_api_error_log"
  ALTER COLUMN "exception_class_name" TYPE TEXT
  USING "exception_class_name"::TEXT;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_file_name" DROP DEFAULT;
ALTER TABLE "infra_api_error_log"
  ALTER COLUMN "exception_file_name" TYPE TEXT
  USING "exception_file_name"::TEXT;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_method_name" DROP DEFAULT;
ALTER TABLE "infra_api_error_log"
  ALTER COLUMN "exception_method_name" TYPE TEXT
  USING "exception_method_name"::TEXT;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "exception_name" DROP DEFAULT;
ALTER TABLE "infra_api_error_log"
  ALTER COLUMN "exception_name" TYPE TEXT
  USING "exception_name"::TEXT;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "request_method" DROP DEFAULT;
ALTER TABLE "infra_api_error_log"
  ALTER COLUMN "request_method" TYPE TEXT
  USING "request_method"::TEXT;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "request_url" DROP DEFAULT;
ALTER TABLE "infra_api_error_log"
  ALTER COLUMN "request_url" TYPE TEXT
  USING "request_url"::TEXT;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "trace_id" DROP DEFAULT;
ALTER TABLE "infra_api_error_log"
  ALTER COLUMN "trace_id" TYPE TEXT
  USING "trace_id"::TEXT;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "user_ip" DROP DEFAULT;
ALTER TABLE "infra_api_error_log"
  ALTER COLUMN "user_ip" TYPE TEXT
  USING "user_ip"::TEXT;
ALTER TABLE "system_login_log" ALTER COLUMN "request_method" DROP DEFAULT;
ALTER TABLE "system_login_log"
  ALTER COLUMN "request_method" TYPE TEXT
  USING "request_method"::TEXT;
ALTER TABLE "system_login_log" ALTER COLUMN "request_url" DROP DEFAULT;
ALTER TABLE "system_login_log"
  ALTER COLUMN "request_url" TYPE TEXT
  USING "request_url"::TEXT;
ALTER TABLE "system_login_log" ALTER COLUMN "trace_id" DROP DEFAULT;
ALTER TABLE "system_login_log"
  ALTER COLUMN "trace_id" TYPE TEXT
  USING "trace_id"::TEXT;
ALTER TABLE "system_login_log" ALTER COLUMN "user_ip" DROP DEFAULT;
ALTER TABLE "system_login_log"
  ALTER COLUMN "user_ip" TYPE TEXT
  USING "user_ip"::TEXT;
ALTER TABLE "system_login_log" ALTER COLUMN "username" DROP DEFAULT;
ALTER TABLE "system_login_log"
  ALTER COLUMN "username" TYPE TEXT
  USING "username"::TEXT;
ALTER TABLE "system_operate_log" ALTER COLUMN "action" DROP DEFAULT;
ALTER TABLE "system_operate_log"
  ALTER COLUMN "action" TYPE TEXT
  USING "action"::TEXT;
ALTER TABLE "system_operate_log" ALTER COLUMN "request_method" DROP DEFAULT;
ALTER TABLE "system_operate_log"
  ALTER COLUMN "request_method" TYPE TEXT
  USING "request_method"::TEXT;
ALTER TABLE "system_operate_log" ALTER COLUMN "request_url" DROP DEFAULT;
ALTER TABLE "system_operate_log"
  ALTER COLUMN "request_url" TYPE TEXT
  USING "request_url"::TEXT;
ALTER TABLE "system_operate_log" ALTER COLUMN "sub_type" DROP DEFAULT;
ALTER TABLE "system_operate_log"
  ALTER COLUMN "sub_type" TYPE TEXT
  USING "sub_type"::TEXT;
ALTER TABLE "system_operate_log" ALTER COLUMN "trace_id" DROP DEFAULT;
ALTER TABLE "system_operate_log"
  ALTER COLUMN "trace_id" TYPE TEXT
  USING "trace_id"::TEXT;
ALTER TABLE "system_operate_log" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "system_operate_log"
  ALTER COLUMN "type" TYPE TEXT
  USING "type"::TEXT;
ALTER TABLE "system_operate_log" ALTER COLUMN "user_ip" DROP DEFAULT;
ALTER TABLE "system_operate_log"
  ALTER COLUMN "user_ip" TYPE TEXT
  USING "user_ip"::TEXT;
