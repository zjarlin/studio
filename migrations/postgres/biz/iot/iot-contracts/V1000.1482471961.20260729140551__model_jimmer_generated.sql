ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "ammeter_device_status";
ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "cabinet_device_status";
ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "deleted_time";
ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "device_energy";
ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "protocol_key";
ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "watermeter_device_status";
ALTER TABLE "iot_device_category" DROP COLUMN IF EXISTS "deleted_time";
ALTER TABLE "iot_product" DROP COLUMN IF EXISTS "deleted_time";
ALTER TABLE "iot_product" DROP COLUMN IF EXISTS "protocol_key";
ALTER TABLE "iot_product" DROP COLUMN IF EXISTS "protocol_type";
ALTER TABLE "iot_product" DROP COLUMN IF EXISTS "tenant_id";
ALTER TABLE "iot_product_category" DROP COLUMN IF EXISTS "deleted_time";
ALTER TABLE "iot_repair_task_record" DROP COLUMN IF EXISTS "after_status";
ALTER TABLE "iot_repair_task_record" DROP COLUMN IF EXISTS "before_status";
ALTER TABLE "iot_threshold_config" DROP COLUMN IF EXISTS "mom";
ALTER TABLE "iot_threshold_config" DROP COLUMN IF EXISTS "mom_balance";
ALTER TABLE "iot_threshold_config" DROP COLUMN IF EXISTS "mom_electric";
ALTER TABLE "iot_threshold_config" DROP COLUMN IF EXISTS "mom_water";
ALTER TABLE "iot_threshold_config" DROP COLUMN IF EXISTS "yoy";
ALTER TABLE "iot_threshold_config" DROP COLUMN IF EXISTS "yoy_balance";
ALTER TABLE "iot_threshold_config" DROP COLUMN IF EXISTS "yoy_electric";
ALTER TABLE "iot_threshold_config" DROP COLUMN IF EXISTS "yoy_water";
CREATE TABLE IF NOT EXISTS "patrol_task_do_patrol_point_mapping" (
  "patrol_task_do_id" BIGINT NOT NULL,
  "iot_patrol_point_do_id" BIGINT NOT NULL,
  PRIMARY KEY ("patrol_task_do_id", "iot_patrol_point_do_id")
);
ALTER TABLE "iot_device" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "iot_device" ALTER COLUMN "latitude" DROP DEFAULT;
ALTER TABLE "iot_device"
  ALTER COLUMN "latitude" TYPE NUMERIC(19, 2)
  USING "latitude"::NUMERIC(19, 2);
ALTER TABLE "iot_device" ALTER COLUMN "longitude" DROP DEFAULT;
ALTER TABLE "iot_device"
  ALTER COLUMN "longitude" TYPE NUMERIC(19, 2)
  USING "longitude"::NUMERIC(19, 2);
ALTER TABLE "iot_device" ALTER COLUMN "tenant_id" DROP DEFAULT;
ALTER TABLE "iot_device" ALTER COLUMN "update_time" DROP DEFAULT;
ALTER TABLE "iot_device_category" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "iot_device_category" ALTER COLUMN "parent_id" DROP DEFAULT;
ALTER TABLE "iot_device_category" ALTER COLUMN "sort" DROP DEFAULT;
ALTER TABLE "iot_device_category" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_device_category"
  ALTER COLUMN "status" TYPE INTEGER
  USING "status"::INTEGER;
ALTER TABLE "iot_device_category" ALTER COLUMN "update_time" DROP DEFAULT;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_product" ALTER COLUMN "auth_type" DROP DEFAULT;
ALTER TABLE "iot_product"
  ALTER COLUMN "auth_type" TYPE INTEGER
  USING "auth_type"::INTEGER;
ALTER TABLE "iot_product" ALTER COLUMN "data_format" DROP DEFAULT;
ALTER TABLE "iot_product"
  ALTER COLUMN "data_format" TYPE INTEGER
  USING "data_format"::INTEGER;
ALTER TABLE "iot_product" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "iot_product" ALTER COLUMN "net_type" DROP DEFAULT;
ALTER TABLE "iot_product"
  ALTER COLUMN "net_type" TYPE INTEGER
  USING "net_type"::INTEGER;
ALTER TABLE "iot_product" ALTER COLUMN "state" DROP DEFAULT;
ALTER TABLE "iot_product"
  ALTER COLUMN "state" TYPE INTEGER
  USING "state"::INTEGER;
ALTER TABLE "iot_product" ALTER COLUMN "update_time" DROP DEFAULT;
ALTER TABLE "iot_product_category" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "iot_product_category" ALTER COLUMN "parent_id" DROP DEFAULT;
ALTER TABLE "iot_product_category" ALTER COLUMN "sort" DROP DEFAULT;
ALTER TABLE "iot_product_category" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_product_category"
  ALTER COLUMN "status" TYPE INTEGER
  USING "status"::INTEGER;
ALTER TABLE "iot_product_category" ALTER COLUMN "tenant_id" DROP DEFAULT;
ALTER TABLE "iot_product_category" ALTER COLUMN "update_time" DROP DEFAULT;
