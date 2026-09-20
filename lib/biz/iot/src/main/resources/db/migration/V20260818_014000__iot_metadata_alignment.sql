-- ddlgenerator 生成的候选迁移；审核后再分配不可变的 Flyway 版本。
CREATE TABLE "ai_power_fault_prediction" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "algorithm_model" TEXT,
  "algorithm_version" TEXT,
  "confidence" DOUBLE PRECISION,
  "deleted" INTEGER NOT NULL,
  "expected_fault_time" TIMESTAMP,
  "feature_summary" TEXT,
  "predicted_fault_type" TEXT,
  "prediction_code" TEXT NOT NULL,
  "prediction_content" TEXT,
  "prediction_level" TEXT,
  "prediction_status" TEXT,
  "prediction_time" TIMESTAMP,
  "prediction_type" TEXT,
  "prediction_window" TEXT,
  "process_description" TEXT,
  "process_status" TEXT,
  "process_time" TIMESTAMP,
  "raw_result_json" TEXT,
  "remark" TEXT,
  "risk_score" DOUBLE PRECISION,
  "suggestion" TEXT,
  "tenant_id" BIGINT,
  "device_id" BIGINT,
  "processor_id" BIGINT,
  PRIMARY KEY ("id")
);
ALTER TABLE "iot_device" ADD COLUMN "topology_limit_current" DOUBLE PRECISION;
ALTER TABLE "iot_device_category" ADD COLUMN "breadcrumb_ids" JSONB;
ALTER TABLE "iot_device_category" ADD COLUMN "breadcrumbs" TEXT;
ALTER TABLE "iot_device_category" ADD COLUMN "leaf_flag" BOOLEAN;
ALTER TABLE "iot_maintenance_task" ADD COLUMN "version" INTEGER;
ALTER TABLE "iot_product_category" ADD COLUMN "breadcrumb_ids" JSONB;
ALTER TABLE "iot_product_category" ADD COLUMN "breadcrumbs" TEXT;
ALTER TABLE "iot_product_category" ADD COLUMN "leaf_flag" BOOLEAN;

WITH RECURSIVE category_path AS (
    SELECT
        category."id",
        category."parent_id",
        ARRAY[category."id"] AS ids,
        ARRAY[COALESCE(category."name", '')] AS names
    FROM "iot_device_category" category
    WHERE category."parent_id" IS NULL
       OR category."parent_id" = 0
       OR NOT EXISTS (
            SELECT 1 FROM "iot_device_category" parent WHERE parent."id" = category."parent_id"
       )
    UNION ALL
    SELECT
        child."id",
        child."parent_id",
        parent.ids || child."id",
        parent.names || COALESCE(child."name", '')
    FROM "iot_device_category" child
    JOIN category_path parent ON parent."id" = child."parent_id"
)
UPDATE "iot_device_category" category
SET
    "breadcrumb_ids" = to_jsonb(category_path.ids),
    "breadcrumbs" = array_to_string(category_path.names, ' / ')
FROM category_path
WHERE category."id" = category_path."id";

UPDATE "iot_device_category" category
SET
    "breadcrumb_ids" = COALESCE(category."breadcrumb_ids", to_jsonb(ARRAY[category."id"])),
    "breadcrumbs" = COALESCE(category."breadcrumbs", category."name"),
    "leaf_flag" = NOT EXISTS (
        SELECT 1 FROM "iot_device_category" child WHERE child."parent_id" = category."id"
    );

WITH RECURSIVE category_path AS (
    SELECT
        category."id",
        category."parent_id",
        ARRAY[category."id"] AS ids,
        ARRAY[COALESCE(category."name", '')] AS names
    FROM "iot_product_category" category
    WHERE category."parent_id" IS NULL
       OR category."parent_id" = 0
       OR NOT EXISTS (
            SELECT 1 FROM "iot_product_category" parent WHERE parent."id" = category."parent_id"
       )
    UNION ALL
    SELECT
        child."id",
        child."parent_id",
        parent.ids || child."id",
        parent.names || COALESCE(child."name", '')
    FROM "iot_product_category" child
    JOIN category_path parent ON parent."id" = child."parent_id"
)
UPDATE "iot_product_category" category
SET
    "breadcrumb_ids" = to_jsonb(category_path.ids),
    "breadcrumbs" = array_to_string(category_path.names, ' / ')
FROM category_path
WHERE category."id" = category_path."id";

UPDATE "iot_product_category" category
SET
    "breadcrumb_ids" = COALESCE(category."breadcrumb_ids", to_jsonb(ARRAY[category."id"])),
    "breadcrumbs" = COALESCE(category."breadcrumbs", category."name"),
    "leaf_flag" = NOT EXISTS (
        SELECT 1 FROM "iot_product_category" child WHERE child."parent_id" = category."id"
    );

UPDATE "iot_maintenance_task" SET "version" = 0 WHERE "version" IS NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "breadcrumb_ids" SET NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "leaf_flag" SET NOT NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "version" SET NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "breadcrumb_ids" SET NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "leaf_flag" SET NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "address" TYPE TEXT;
ALTER TABLE "iot_device" ALTER COLUMN "address" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "config" TYPE JSONB USING "config"::JSONB;
ALTER TABLE "iot_device" ALTER COLUMN "config" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "device_key" TYPE TEXT;
ALTER TABLE "iot_device" ALTER COLUMN "device_key" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "device_status" TYPE TEXT;
ALTER TABLE "iot_device" ALTER COLUMN "device_status" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "display_config" TYPE JSONB USING "display_config"::JSONB;
ALTER TABLE "iot_device" ALTER COLUMN "display_config" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "image" TYPE TEXT;
ALTER TABLE "iot_device" ALTER COLUMN "image" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "industry_type" TYPE TEXT;
ALTER TABLE "iot_device" ALTER COLUMN "industry_type" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "name" TYPE TEXT;
ALTER TABLE "iot_device" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "serial_number" TYPE TEXT;
ALTER TABLE "iot_device" ALTER COLUMN "serial_number" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "video_url" TYPE TEXT;
ALTER TABLE "iot_device" ALTER COLUMN "video_url" DROP NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "description" TYPE TEXT;
ALTER TABLE "iot_device_category" ALTER COLUMN "description" DROP NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "name" TYPE TEXT;
ALTER TABLE "iot_device_category" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "type" TYPE TEXT;
ALTER TABLE "iot_device_category" ALTER COLUMN "type" DROP NOT NULL;
ALTER TABLE "iot_device_command" ALTER COLUMN "protocol_type" TYPE TEXT;
ALTER TABLE "iot_device_command" ALTER COLUMN "protocol_type" DROP NOT NULL;
ALTER TABLE "iot_device_event" ALTER COLUMN "description" TYPE TEXT;
ALTER TABLE "iot_device_event" ALTER COLUMN "description" DROP NOT NULL;
ALTER TABLE "iot_device_event" ALTER COLUMN "event_content" TYPE TEXT;
ALTER TABLE "iot_device_event" ALTER COLUMN "event_content" DROP NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "from_device_id" TYPE BIGINT;
ALTER TABLE "iot_device_relation" ALTER COLUMN "from_device_id" SET NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "relation" TYPE TEXT;
ALTER TABLE "iot_device_relation" ALTER COLUMN "relation" DROP NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "remark" TYPE TEXT;
ALTER TABLE "iot_device_relation" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "to_device_id" TYPE BIGINT;
ALTER TABLE "iot_device_relation" ALTER COLUMN "to_device_id" SET NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "alarm_content" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "alarm_content" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "alarm_type" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "alarm_type" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "fault_type" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "fault_type" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "metric_code" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "metric_code" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "metric_name" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "metric_name" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "metric_value" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "metric_value" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "process_description" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "process_description" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "remark" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "rule_code" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "rule_code" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "rule_name" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "rule_name" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "threshold_value" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "threshold_value" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "trigger_source" TYPE TEXT;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "trigger_source" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "device_id" TYPE BIGINT;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "device_id" SET NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "handler_mobile" TYPE TEXT;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "handler_mobile" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "handler_name" TYPE TEXT;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "handler_name" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "notice" TYPE TEXT;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "notice" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "standard" TYPE TEXT;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "standard" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "tools" TYPE TEXT;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "tools" DROP NOT NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "handler_mobile" TYPE TEXT;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "handler_mobile" DROP NOT NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "handler_name" TYPE TEXT;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "handler_name" DROP NOT NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "maintenance_plan_id" TYPE BIGINT;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "maintenance_plan_id" SET NOT NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "maintenance_result" TYPE TEXT;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "maintenance_result" DROP NOT NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "notice" TYPE TEXT;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "notice" DROP NOT NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "order_no" TYPE TEXT;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "order_no" DROP NOT NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "standard" TYPE TEXT;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "standard" DROP NOT NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "task_status" TYPE TEXT USING CASE "task_status"
  WHEN 0 THEN 'PENDING'
  WHEN 1 THEN 'PROCESSING'
  WHEN 2 THEN 'COMPLETED'
  WHEN 3 THEN 'OVERDUE'
  ELSE NULL
END;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "task_status" DROP NOT NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "tools" TYPE TEXT;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "tools" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_description" TYPE TEXT;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_description" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_location" TYPE TEXT;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_location" SET NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_type" TYPE TEXT;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_type" SET NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "image_file_ids" TYPE TEXT;
ALTER TABLE "iot_malfunction" ALTER COLUMN "image_file_ids" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "order_no" TYPE TEXT;
ALTER TABLE "iot_malfunction" ALTER COLUMN "order_no" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "urgent_status" TYPE TEXT;
ALTER TABLE "iot_malfunction" ALTER COLUMN "urgent_status" SET NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "video_file_ids" TYPE TEXT;
ALTER TABLE "iot_malfunction" ALTER COLUMN "video_file_ids" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "cycle_type" TYPE TEXT;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "cycle_type" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "cycle_value" TYPE TEXT;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "cycle_value" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "handler_mobile" TYPE TEXT;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "handler_mobile" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "handler_name" TYPE TEXT;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "handler_name" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "plan_name" TYPE TEXT;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "plan_name" SET NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "plan_no" TYPE TEXT;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "plan_no" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "remark" TYPE TEXT;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "route_id" TYPE BIGINT;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "route_id" SET NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "location_name" TYPE TEXT;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "location_name" SET NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "point_name" TYPE TEXT;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "point_name" SET NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "point_no" TYPE TEXT;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "point_no" DROP NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "point_type" TYPE TEXT;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "point_type" SET NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "remark" TYPE TEXT;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "remark" TYPE TEXT;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "route_name" TYPE TEXT;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "route_name" SET NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "route_no" TYPE TEXT;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "route_no" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "description" TYPE TEXT;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "description" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handle_content" TYPE TEXT;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handle_content" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handle_file_ids" TYPE TEXT;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handle_file_ids" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handler_mobile" TYPE TEXT;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handler_mobile" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handler_name" TYPE TEXT;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handler_name" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "latitude" TYPE DOUBLE PRECISION;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "latitude" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "location_name" TYPE TEXT;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "location_name" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "longitude" TYPE DOUBLE PRECISION;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "longitude" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "task_no" TYPE TEXT;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "task_no" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "title" TYPE TEXT;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "title" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "config" TYPE TEXT;
ALTER TABLE "iot_product" ALTER COLUMN "config" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "description" TYPE TEXT;
ALTER TABLE "iot_product" ALTER COLUMN "description" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "icon" TYPE TEXT;
ALTER TABLE "iot_product" ALTER COLUMN "icon" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "image" TYPE TEXT;
ALTER TABLE "iot_product" ALTER COLUMN "image" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "manufacturer" TYPE TEXT;
ALTER TABLE "iot_product" ALTER COLUMN "manufacturer" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "model" TYPE TEXT;
ALTER TABLE "iot_product" ALTER COLUMN "model" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "name" TYPE TEXT;
ALTER TABLE "iot_product" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "product_key" TYPE TEXT;
ALTER TABLE "iot_product" ALTER COLUMN "product_key" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "remark" TYPE TEXT;
ALTER TABLE "iot_product" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "use_scenarios" TYPE TEXT;
ALTER TABLE "iot_product" ALTER COLUMN "use_scenarios" DROP NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "description" TYPE TEXT;
ALTER TABLE "iot_product_category" ALTER COLUMN "description" DROP NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "name" TYPE TEXT;
ALTER TABLE "iot_product_category" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "type" TYPE TEXT;
ALTER TABLE "iot_product_category" ALTER COLUMN "type" DROP NOT NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "config" TYPE TEXT;
ALTER TABLE "iot_protocol" ALTER COLUMN "config" DROP NOT NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "name" TYPE TEXT;
ALTER TABLE "iot_protocol" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "protocol_key" TYPE TEXT;
ALTER TABLE "iot_protocol" ALTER COLUMN "protocol_key" DROP NOT NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "remark" TYPE TEXT;
ALTER TABLE "iot_repair_task" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "handle_content" TYPE TEXT;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "handle_content" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "handle_file_ids" TYPE TEXT;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "handle_file_ids" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "remark" TYPE TEXT;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "repair_images" TYPE TEXT;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "repair_images" DROP NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "remark" TYPE TEXT;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "rule_name" TYPE TEXT;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "rule_name" SET NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "access_mode" TYPE TEXT;
ALTER TABLE "iot_thing_model" ALTER COLUMN "access_mode" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "data_type" TYPE TEXT;
ALTER TABLE "iot_thing_model" ALTER COLUMN "data_type" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "description" TYPE TEXT;
ALTER TABLE "iot_thing_model" ALTER COLUMN "description" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "event_spec" TYPE JSONB USING "event_spec"::JSONB;
ALTER TABLE "iot_thing_model" ALTER COLUMN "event_spec" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "identifier" TYPE TEXT;
ALTER TABLE "iot_thing_model" ALTER COLUMN "identifier" SET NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "name" TYPE TEXT;
ALTER TABLE "iot_thing_model" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "property_spec" TYPE JSONB USING "property_spec"::JSONB;
ALTER TABLE "iot_thing_model" ALTER COLUMN "property_spec" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "protocol_spec" TYPE JSONB USING "protocol_spec"::JSONB;
ALTER TABLE "iot_thing_model" ALTER COLUMN "protocol_spec" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "service_spec" TYPE JSONB USING "service_spec"::JSONB;
ALTER TABLE "iot_thing_model" ALTER COLUMN "service_spec" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "type" TYPE TEXT;
ALTER TABLE "iot_thing_model" ALTER COLUMN "type" SET NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "unit" TYPE TEXT;
ALTER TABLE "iot_thing_model" ALTER COLUMN "unit" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "alert_rule_name" TYPE TEXT;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "alert_rule_name" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "cacle" TYPE JSONB USING "cacle"::JSONB;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "cacle" SET NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "warning_label" TYPE TEXT;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "warning_label" DROP NOT NULL;
