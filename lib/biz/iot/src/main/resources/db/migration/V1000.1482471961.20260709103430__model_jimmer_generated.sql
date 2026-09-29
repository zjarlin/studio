ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "access_mode" VARCHAR(255);
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "data_type" VARCHAR(255);
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "unit" VARCHAR(255);
COMMENT ON COLUMN "iot_thing_model"."access_mode" IS '
 属性。
';
COMMENT ON COLUMN "iot_thing_model"."data_type" IS '
 数据类型。
';
COMMENT ON COLUMN "iot_thing_model"."unit" IS '
 单位。
';
