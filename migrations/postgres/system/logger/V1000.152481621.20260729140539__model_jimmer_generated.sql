ALTER TABLE "system_operate_log" DROP COLUMN IF EXISTS "operate_type";
ALTER TABLE "system_operate_log" DROP COLUMN IF EXISTS "result";
ALTER TABLE "infra_api_access_log" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "infra_api_error_log" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "system_login_log" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "system_operate_log" ALTER COLUMN "id" DROP DEFAULT;
