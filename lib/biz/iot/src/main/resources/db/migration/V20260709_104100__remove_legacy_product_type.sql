ALTER TABLE "iot_product"
  DROP COLUMN IF EXISTS "type";

ALTER TABLE "iot_thing_model"
  DROP COLUMN IF EXISTS "status";
