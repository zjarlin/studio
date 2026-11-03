ALTER TABLE "iot_malfunction" DROP COLUMN IF EXISTS "reporter_mobile";
ALTER TABLE "iot_malfunction" DROP COLUMN IF EXISTS "reporter_name";
COMMENT ON COLUMN "iot_malfunction"."reporter_id" IS '上报人。 ';
