ALTER TABLE "system_operate_log" ALTER COLUMN "extra" DROP DEFAULT;
ALTER TABLE "system_operate_log"
  ALTER COLUMN "extra" TYPE TEXT
  USING "extra"::TEXT;
COMMENT ON COLUMN "infra_api_access_log"."user_id" IS '
 访问用户。
';
COMMENT ON COLUMN "infra_api_error_log"."user_id" IS '
 异常请求用户。
';
COMMENT ON COLUMN "system_login_log"."user_id" IS '
 登录用户。
';
COMMENT ON COLUMN "system_operate_log"."user_id" IS '
 操作用户编号。
';
