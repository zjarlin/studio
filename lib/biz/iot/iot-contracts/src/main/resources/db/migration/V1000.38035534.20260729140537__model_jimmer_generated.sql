ALTER TABLE "iot_project" DROP COLUMN IF EXISTS "deleted_time";
ALTER TABLE "iot_project" DROP COLUMN IF EXISTS "tenant_id";
ALTER TABLE "iot_project" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "iot_project" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_project"
  ALTER COLUMN "status" TYPE INTEGER
  USING "status"::INTEGER;
ALTER TABLE "iot_project" ALTER COLUMN "update_time" DROP DEFAULT;
