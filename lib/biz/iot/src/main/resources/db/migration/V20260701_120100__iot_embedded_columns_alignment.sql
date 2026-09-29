ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "property" TEXT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "property_type" VARCHAR(255);
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "property_unit" VARCHAR(255);

UPDATE "iot_thing_model"
SET "property" = "property_spec"
WHERE "property" IS NULL
  AND "property_spec" IS NOT NULL;

ALTER TABLE "iot_thing_model" ALTER COLUMN "property" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "property_type" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "property_unit" DROP NOT NULL;

COMMENT ON COLUMN "iot_thing_model"."property" IS '属性 JSON 配置。';
COMMENT ON COLUMN "iot_thing_model"."property_type" IS '属性类型。';
COMMENT ON COLUMN "iot_thing_model"."property_unit" IS '属性单位。';

ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "mom" VARCHAR(255);
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "mom_electric" VARCHAR(255);
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "mom_water" VARCHAR(255);
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "mom_balance" VARCHAR(255);
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "yoy" VARCHAR(255);
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "yoy_electric" VARCHAR(255);
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "yoy_water" VARCHAR(255);
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "yoy_balance" VARCHAR(255);

ALTER TABLE "iot_threshold_config" ALTER COLUMN "mom" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "mom_electric" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "mom_water" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "mom_balance" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "yoy" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "yoy_electric" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "yoy_water" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "yoy_balance" DROP NOT NULL;

COMMENT ON COLUMN "iot_threshold_config"."mom" IS '环比。';
COMMENT ON COLUMN "iot_threshold_config"."mom_electric" IS '环比用电阈值。';
COMMENT ON COLUMN "iot_threshold_config"."mom_water" IS '环比用水阈值。';
COMMENT ON COLUMN "iot_threshold_config"."mom_balance" IS '环比余额阈值。';
COMMENT ON COLUMN "iot_threshold_config"."yoy" IS '同比。';
COMMENT ON COLUMN "iot_threshold_config"."yoy_electric" IS '同比用电阈值。';
COMMENT ON COLUMN "iot_threshold_config"."yoy_water" IS '同比用水阈值。';
COMMENT ON COLUMN "iot_threshold_config"."yoy_balance" IS '同比余额阈值。';
