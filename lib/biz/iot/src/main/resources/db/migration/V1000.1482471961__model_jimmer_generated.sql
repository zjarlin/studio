CREATE TABLE IF NOT EXISTS "iot_device" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "name" VARCHAR(255),
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "online_time" TIMESTAMP,
  "offline_time" TIMESTAMP,
  "active_time" TIMESTAMP,
  "keepalive_time" INTEGER,
  "start_flag" VARCHAR(255),
  "power_off" BOOLEAN,
  "correspond_flag" VARCHAR(255),
  "limit_current" DOUBLE PRECISION,
  "capacity" VARCHAR(255),
  "latitude" NUMERIC(19, 2),
  "longitude" NUMERIC(19, 2),
  "device_key" VARCHAR(255) NOT NULL,
  "serial_number" VARCHAR(255),
  "industry_type" VARCHAR(255),
  "device_family" VARCHAR(255),
  "power_supply_type" TEXT,
  "product_id" BIGINT,
  "area_id" BIGINT,
  "address" VARCHAR(255),
  "config" VARCHAR(255),
  "video_url" VARCHAR(255),
  "image" VARCHAR(255),
  "project_id" BIGINT,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_device_relation" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "remark" VARCHAR(255),
  "from_device_id" BIGINT,
  "to_device_id" BIGINT,
  "relation" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_device_category" (
  "name" VARCHAR(255),
  "description" VARCHAR(255) NOT NULL,
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "sort" INTEGER,
  "status" INTEGER NOT NULL,
  "parent_id" BIGINT,
  "type" TEXT,
  "limit_current" DOUBLE PRECISION,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_fault_alarm" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "device_id" BIGINT,
  "rule_code" VARCHAR(255),
  "rule_name" VARCHAR(255),
  "alarm_level" TEXT,
  "alarm_status" TEXT,
  "alarm_type" VARCHAR(255),
  "fault_type" VARCHAR(255),
  "trigger_source" TEXT,
  "metric_code" VARCHAR(255),
  "metric_name" VARCHAR(255),
  "metric_value" VARCHAR(255),
  "threshold_value" VARCHAR(255),
  "alarm_content" VARCHAR(255),
  "alarm_time" TIMESTAMP,
  "recover_time" TIMESTAMP,
  "process_status" TEXT,
  "process_description" VARCHAR(255),
  "processor_id" BIGINT,
  "process_time" TIMESTAMP,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_patrol_plan" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "status" INTEGER NOT NULL,
  "plan_no" VARCHAR(255),
  "plan_name" VARCHAR(255) NOT NULL,
  "device_id" BIGINT,
  "route_id" BIGINT,
  "project_id" BIGINT,
  "cycle_type" VARCHAR(255),
  "cycle_value" VARCHAR(255),
  "start_date" DATE,
  "end_date" DATE,
  "start_time" TIME,
  "end_time" TIME,
  "plan_time" TIMESTAMP,
  "deadline_time" TIMESTAMP,
  "handler_id" BIGINT,
  "handler_name" VARCHAR(255),
  "handler_mobile" VARCHAR(255),
  "last_generate_time" TIMESTAMP,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_patrol_point" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "status" INTEGER NOT NULL,
  "point_no" VARCHAR(255),
  "point_name" VARCHAR(255) NOT NULL,
  "point_type" VARCHAR(255) NOT NULL,
  "location_name" VARCHAR(255) NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_patrol_route" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "status" INTEGER NOT NULL,
  "route_no" VARCHAR(255),
  "route_name" VARCHAR(255) NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_patrol_task" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "description" VARCHAR(255) NOT NULL,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "status" INTEGER NOT NULL,
  "latitude" NUMERIC(19, 2),
  "longitude" NUMERIC(19, 2),
  "task_no" VARCHAR(255),
  "title" VARCHAR(255),
  "project_id" BIGINT,
  "device_id" BIGINT,
  "plan_time" TIMESTAMP,
  "deadline_time" TIMESTAMP,
  "handler_id" BIGINT,
  "handler_name" VARCHAR(255),
  "handler_mobile" VARCHAR(255),
  "handle_content" VARCHAR(255),
  "handle_file_ids" VARCHAR(255),
  "handle_time" TIMESTAMP,
  "patrol_route_id" BIGINT,
  "patrol_plan_id" BIGINT,
  "location_name" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_maintenance_plan" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "status" INTEGER NOT NULL,
  "device_id" BIGINT,
  "maintenance_type" TEXT,
  "period_days" INTEGER NOT NULL,
  "plan_status" TEXT,
  "handler_id" BIGINT,
  "item_checklist" JSONB NOT NULL,
  "tools" VARCHAR(255),
  "standard" VARCHAR(255),
  "notice" VARCHAR(255),
  "last_generate_time" TIMESTAMP,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_maintenance_record" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "maintenance_plan_id" BIGINT,
  "planned_time" TIMESTAMP NOT NULL,
  "complete_time" TIMESTAMP,
  "item_checklist" JSONB NOT NULL,
  "tools" VARCHAR(255),
  "standard" VARCHAR(255),
  "notice" VARCHAR(255),
  "maintenance_result" VARCHAR(255),
  "record_status" TEXT,
  "duration_seconds" BIGINT,
  "images" JSONB NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_product" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "remark" VARCHAR(255),
  "name" VARCHAR(255),
  "product_key" VARCHAR(255),
  "category_id" BIGINT,
  "manufacturer" VARCHAR(255),
  "model" VARCHAR(255),
  "icon" VARCHAR(255),
  "description" VARCHAR(255),
  "protocol_id" BIGINT,
  "data_format" INTEGER,
  "net_type" INTEGER,
  "auth_type" INTEGER,
  "config" VARCHAR(255),
  "state" INTEGER,
  "use_scenarios" VARCHAR(255),
  "image" VARCHAR(255),
  "project_id" BIGINT,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_product_category" (
  "description" VARCHAR(255) NOT NULL,
  "name" VARCHAR(255),
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "sort" INTEGER,
  "status" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "dir_level" INTEGER,
  "parent_id" BIGINT,
  "type" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_protocol" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "name" VARCHAR(255),
  "protocol_type" INTEGER NOT NULL,
  "protocol_key" VARCHAR(255),
  "config" VARCHAR(255),
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_rule_engine_rule" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "status" INTEGER NOT NULL,
  "remark" VARCHAR(255),
  "rule_name" VARCHAR(255) NOT NULL,
  "trigger_when" JSONB NOT NULL,
  "disable_when" JSONB,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_thing_model" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "name" VARCHAR(255),
  "deleted" INTEGER NOT NULL,
  "description" VARCHAR(255) NOT NULL,
  "product_id" BIGINT,
  "identifier" VARCHAR(255) NOT NULL,
  "type" TEXT NOT NULL,
  "access_mode" VARCHAR(255),
  "data_type" VARCHAR(255),
  "unit" VARCHAR(255),
  "event_spec" TEXT,
  "service_spec" TEXT,
  "property_spec" TEXT,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_threshold_config" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "alert_rule_name" VARCHAR(255),
  "device_id" BIGINT NOT NULL,
  "warning_label" VARCHAR(255),
  "cacle" TEXT NOT NULL,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_malfunction" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "order_no" VARCHAR(255),
  "fault_type" VARCHAR(255) NOT NULL,
  "device_id" BIGINT,
  "fault_location" VARCHAR(255) NOT NULL,
  "urgent_status" VARCHAR(255) NOT NULL,
  "fault_description" VARCHAR(255),
  "image_file_ids" VARCHAR(255),
  "video_file_ids" VARCHAR(255),
  "reporting_time" TIMESTAMP,
  "reporter_id" BIGINT,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_repair_task" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "task_status" INTEGER,
  "malfunction_id" BIGINT,
  "assignee_id" BIGINT,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_repair_task_record" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "repair_task_id" BIGINT,
  "operator_id" BIGINT,
  "status" INTEGER,
  "handle_content" VARCHAR(255),
  "handle_file_ids" VARCHAR(255),
  "repair_images" VARCHAR(255),
  "handle_time" TIMESTAMP,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "device_category_mapping" (
  "device_id" BIGINT NOT NULL,
  "iot_device_category_do_id" BIGINT NOT NULL,
  PRIMARY KEY ("device_id", "iot_device_category_do_id")
);
CREATE TABLE IF NOT EXISTS "patrol_route_do_route_point_mapping" (
  "patrol_route_do_id" BIGINT NOT NULL,
  "iot_patrol_point_do_id" BIGINT NOT NULL,
  PRIMARY KEY ("patrol_route_do_id", "iot_patrol_point_do_id")
);
CREATE TABLE IF NOT EXISTS "patrol_task_do_patrol_point_mapping" (
  "patrol_task_do_id" BIGINT NOT NULL,
  "iot_patrol_point_do_id" BIGINT NOT NULL,
  PRIMARY KEY ("patrol_task_do_id", "iot_patrol_point_do_id")
);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_device" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_device" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_device" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_device" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "online_time" TIMESTAMP;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "offline_time" TIMESTAMP;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "active_time" TIMESTAMP;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "keepalive_time" INTEGER;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "start_flag" VARCHAR(255);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "power_off" BOOLEAN;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "correspond_flag" VARCHAR(255);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "limit_current" DOUBLE PRECISION;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "capacity" VARCHAR(255);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "latitude" NUMERIC(19, 2);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "longitude" NUMERIC(19, 2);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "device_key" VARCHAR(255) DEFAULT '';
UPDATE "iot_device" SET "device_key" = '' WHERE "device_key" IS NULL;
ALTER TABLE "iot_device" ALTER COLUMN "device_key" SET NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "device_key" DROP DEFAULT;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "serial_number" VARCHAR(255);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "industry_type" VARCHAR(255);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "device_family" VARCHAR(255);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "power_supply_type" TEXT;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "product_id" BIGINT;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "area_id" BIGINT;
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "address" VARCHAR(255);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "config" VARCHAR(255);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "video_url" VARCHAR(255);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "image" VARCHAR(255);
ALTER TABLE "iot_device" ADD COLUMN IF NOT EXISTS "project_id" BIGINT;
ALTER TABLE "iot_device" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "online_time" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "offline_time" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "active_time" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "keepalive_time" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "start_flag" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "power_off" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "correspond_flag" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "limit_current" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "capacity" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "latitude" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "longitude" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "serial_number" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "industry_type" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "device_family" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "power_supply_type" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "product_id" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "area_id" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "address" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "config" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "video_url" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "image" DROP NOT NULL;
ALTER TABLE "iot_device" ALTER COLUMN "project_id" DROP NOT NULL;
ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_device_relation" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_device_relation" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "from_device_id" BIGINT;
ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "to_device_id" BIGINT;
ALTER TABLE "iot_device_relation" ADD COLUMN IF NOT EXISTS "relation" VARCHAR(255);
ALTER TABLE "iot_device_relation" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "from_device_id" DROP NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "to_device_id" DROP NOT NULL;
ALTER TABLE "iot_device_relation" ALTER COLUMN "relation" DROP NOT NULL;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "description" VARCHAR(255) DEFAULT '';
UPDATE "iot_device_category" SET "description" = '' WHERE "description" IS NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "description" SET NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "description" DROP DEFAULT;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_device_category" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_device_category" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "sort" INTEGER;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "iot_device_category" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "parent_id" BIGINT;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "type" TEXT;
ALTER TABLE "iot_device_category" ADD COLUMN IF NOT EXISTS "limit_current" DOUBLE PRECISION;
ALTER TABLE "iot_device_category" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "sort" DROP NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "parent_id" DROP NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "type" DROP NOT NULL;
ALTER TABLE "iot_device_category" ALTER COLUMN "limit_current" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_fault_alarm" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_fault_alarm" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "device_id" BIGINT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "rule_code" VARCHAR(255);
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "rule_name" VARCHAR(255);
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "alarm_level" TEXT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "alarm_status" TEXT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "alarm_type" VARCHAR(255);
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "fault_type" VARCHAR(255);
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "trigger_source" TEXT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "metric_code" VARCHAR(255);
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "metric_name" VARCHAR(255);
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "metric_value" VARCHAR(255);
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "threshold_value" VARCHAR(255);
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "alarm_content" VARCHAR(255);
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "alarm_time" TIMESTAMP;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "recover_time" TIMESTAMP;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "process_status" TEXT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "process_description" VARCHAR(255);
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "processor_id" BIGINT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN IF NOT EXISTS "process_time" TIMESTAMP;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "device_id" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "rule_code" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "rule_name" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "alarm_level" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "alarm_status" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "alarm_type" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "fault_type" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "trigger_source" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "metric_code" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "metric_name" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "metric_value" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "threshold_value" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "alarm_content" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "alarm_time" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "recover_time" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "process_status" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "process_description" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "processor_id" DROP NOT NULL;
ALTER TABLE "iot_fault_alarm" ALTER COLUMN "process_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_patrol_plan" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_patrol_plan" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "iot_patrol_plan" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "plan_no" VARCHAR(255);
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "plan_name" VARCHAR(255) DEFAULT '';
UPDATE "iot_patrol_plan" SET "plan_name" = '' WHERE "plan_name" IS NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "plan_name" SET NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "plan_name" DROP DEFAULT;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "device_id" BIGINT;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "route_id" BIGINT;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "project_id" BIGINT;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "cycle_type" VARCHAR(255);
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "cycle_value" VARCHAR(255);
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "start_date" DATE;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "end_date" DATE;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "start_time" TIME;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "end_time" TIME;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "plan_time" TIMESTAMP;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "deadline_time" TIMESTAMP;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "handler_id" BIGINT;
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "handler_name" VARCHAR(255);
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "handler_mobile" VARCHAR(255);
ALTER TABLE "iot_patrol_plan" ADD COLUMN IF NOT EXISTS "last_generate_time" TIMESTAMP;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "plan_no" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "device_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "route_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "project_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "cycle_type" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "cycle_value" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "start_date" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "end_date" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "start_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "end_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "plan_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "deadline_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "handler_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "handler_name" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "handler_mobile" DROP NOT NULL;
ALTER TABLE "iot_patrol_plan" ALTER COLUMN "last_generate_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_patrol_point" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_patrol_point" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "iot_patrol_point" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "point_no" VARCHAR(255);
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "point_name" VARCHAR(255) DEFAULT '';
UPDATE "iot_patrol_point" SET "point_name" = '' WHERE "point_name" IS NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "point_name" SET NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "point_name" DROP DEFAULT;
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "point_type" VARCHAR(255) DEFAULT '';
UPDATE "iot_patrol_point" SET "point_type" = '' WHERE "point_type" IS NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "point_type" SET NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "point_type" DROP DEFAULT;
ALTER TABLE "iot_patrol_point" ADD COLUMN IF NOT EXISTS "location_name" VARCHAR(255) DEFAULT '';
UPDATE "iot_patrol_point" SET "location_name" = '' WHERE "location_name" IS NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "location_name" SET NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "location_name" DROP DEFAULT;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_patrol_point" ALTER COLUMN "point_no" DROP NOT NULL;
ALTER TABLE "iot_patrol_route" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_patrol_route" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_patrol_route" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_patrol_route" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_patrol_route" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_patrol_route" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_patrol_route" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_patrol_route" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_patrol_route" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_patrol_route" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "iot_patrol_route" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "iot_patrol_route" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_patrol_route" ADD COLUMN IF NOT EXISTS "route_no" VARCHAR(255);
ALTER TABLE "iot_patrol_route" ADD COLUMN IF NOT EXISTS "route_name" VARCHAR(255) DEFAULT '';
UPDATE "iot_patrol_route" SET "route_name" = '' WHERE "route_name" IS NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "route_name" SET NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "route_name" DROP DEFAULT;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_patrol_route" ALTER COLUMN "route_no" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_patrol_task" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "description" VARCHAR(255) DEFAULT '';
UPDATE "iot_patrol_task" SET "description" = '' WHERE "description" IS NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "description" SET NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "description" DROP DEFAULT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_patrol_task" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "iot_patrol_task" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "latitude" NUMERIC(19, 2);
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "longitude" NUMERIC(19, 2);
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "task_no" VARCHAR(255);
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "title" VARCHAR(255);
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "project_id" BIGINT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "device_id" BIGINT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "plan_time" TIMESTAMP;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "deadline_time" TIMESTAMP;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "handler_id" BIGINT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "handler_name" VARCHAR(255);
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "handler_mobile" VARCHAR(255);
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "handle_content" VARCHAR(255);
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "handle_file_ids" VARCHAR(255);
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "handle_time" TIMESTAMP;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "patrol_route_id" BIGINT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "patrol_plan_id" BIGINT;
ALTER TABLE "iot_patrol_task" ADD COLUMN IF NOT EXISTS "location_name" VARCHAR(255);
ALTER TABLE "iot_patrol_task" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "latitude" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "longitude" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "task_no" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "title" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "project_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "device_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "plan_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "deadline_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handler_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handler_name" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handler_mobile" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handle_content" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handle_file_ids" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "handle_time" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "patrol_route_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "patrol_plan_id" DROP NOT NULL;
ALTER TABLE "iot_patrol_task" ALTER COLUMN "location_name" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_maintenance_plan" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_maintenance_plan" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "iot_maintenance_plan" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "device_id" BIGINT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "maintenance_type" TEXT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "period_days" INTEGER DEFAULT 0;
UPDATE "iot_maintenance_plan" SET "period_days" = 0 WHERE "period_days" IS NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "period_days" SET NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "period_days" DROP DEFAULT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "plan_status" TEXT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "handler_id" BIGINT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "item_checklist" JSONB DEFAULT '{}'::jsonb;
UPDATE "iot_maintenance_plan" SET "item_checklist" = '{}'::jsonb WHERE "item_checklist" IS NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "item_checklist" SET NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "item_checklist" DROP DEFAULT;
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "tools" VARCHAR(255);
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "standard" VARCHAR(255);
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "notice" VARCHAR(255);
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "last_generate_time" TIMESTAMP;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "device_id" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "maintenance_type" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "plan_status" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "handler_id" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "tools" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "standard" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "notice" DROP NOT NULL;
ALTER TABLE "iot_maintenance_plan" ALTER COLUMN "last_generate_time" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_maintenance_record" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_maintenance_record" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "maintenance_plan_id" BIGINT;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "planned_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_maintenance_record" SET "planned_time" = CURRENT_TIMESTAMP WHERE "planned_time" IS NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "planned_time" SET NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "planned_time" DROP DEFAULT;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "complete_time" TIMESTAMP;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "item_checklist" JSONB DEFAULT '{}'::jsonb;
UPDATE "iot_maintenance_record" SET "item_checklist" = '{}'::jsonb WHERE "item_checklist" IS NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "item_checklist" SET NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "item_checklist" DROP DEFAULT;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "tools" VARCHAR(255);
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "standard" VARCHAR(255);
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "notice" VARCHAR(255);
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "maintenance_result" VARCHAR(255);
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "record_status" TEXT;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "duration_seconds" BIGINT;
ALTER TABLE "iot_maintenance_record" ADD COLUMN IF NOT EXISTS "images" JSONB DEFAULT '{}'::jsonb;
UPDATE "iot_maintenance_record" SET "images" = '{}'::jsonb WHERE "images" IS NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "images" SET NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "images" DROP DEFAULT;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "maintenance_plan_id" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "complete_time" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "tools" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "standard" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "notice" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "maintenance_result" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "record_status" DROP NOT NULL;
ALTER TABLE "iot_maintenance_record" ALTER COLUMN "duration_seconds" DROP NOT NULL;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_product" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_product" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_product" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_product" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "product_key" VARCHAR(255);
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "category_id" BIGINT;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "manufacturer" VARCHAR(255);
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "model" VARCHAR(255);
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "icon" VARCHAR(255);
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "description" VARCHAR(255);
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "protocol_id" BIGINT;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "data_format" INTEGER;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "net_type" INTEGER;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "auth_type" INTEGER;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "config" VARCHAR(255);
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "state" INTEGER;
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "use_scenarios" VARCHAR(255);
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "image" VARCHAR(255);
ALTER TABLE "iot_product" ADD COLUMN IF NOT EXISTS "project_id" BIGINT;
ALTER TABLE "iot_product" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "product_key" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "category_id" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "manufacturer" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "model" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "icon" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "description" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "protocol_id" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "data_format" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "net_type" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "auth_type" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "config" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "state" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "use_scenarios" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "image" DROP NOT NULL;
ALTER TABLE "iot_product" ALTER COLUMN "project_id" DROP NOT NULL;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "description" VARCHAR(255) DEFAULT '';
UPDATE "iot_product_category" SET "description" = '' WHERE "description" IS NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "description" SET NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "description" DROP DEFAULT;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_product_category" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_product_category" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "sort" INTEGER;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "iot_product_category" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "dir_level" INTEGER;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "parent_id" BIGINT;
ALTER TABLE "iot_product_category" ADD COLUMN IF NOT EXISTS "type" VARCHAR(255);
ALTER TABLE "iot_product_category" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "sort" DROP NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "dir_level" DROP NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "parent_id" DROP NOT NULL;
ALTER TABLE "iot_product_category" ALTER COLUMN "type" DROP NOT NULL;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_protocol" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_protocol" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "protocol_type" INTEGER DEFAULT 0;
UPDATE "iot_protocol" SET "protocol_type" = 0 WHERE "protocol_type" IS NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "protocol_type" SET NOT NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "protocol_type" DROP DEFAULT;
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "protocol_key" VARCHAR(255);
ALTER TABLE "iot_protocol" ADD COLUMN IF NOT EXISTS "config" VARCHAR(255);
ALTER TABLE "iot_protocol" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "protocol_key" DROP NOT NULL;
ALTER TABLE "iot_protocol" ALTER COLUMN "config" DROP NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_rule_engine_rule" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_rule_engine_rule" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "status" INTEGER DEFAULT 0;
UPDATE "iot_rule_engine_rule" SET "status" = 0 WHERE "status" IS NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "status" SET NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "rule_name" VARCHAR(255) DEFAULT '';
UPDATE "iot_rule_engine_rule" SET "rule_name" = '' WHERE "rule_name" IS NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "rule_name" SET NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "rule_name" DROP DEFAULT;
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "trigger_when" JSONB DEFAULT '{}'::jsonb;
UPDATE "iot_rule_engine_rule" SET "trigger_when" = '{}'::jsonb WHERE "trigger_when" IS NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "trigger_when" SET NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "trigger_when" DROP DEFAULT;
ALTER TABLE "iot_rule_engine_rule" ADD COLUMN IF NOT EXISTS "disable_when" JSONB;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_rule_engine_rule" ALTER COLUMN "disable_when" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_thing_model" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "name" VARCHAR(255);
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_thing_model" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "description" VARCHAR(255) DEFAULT '';
UPDATE "iot_thing_model" SET "description" = '' WHERE "description" IS NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "description" SET NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "description" DROP DEFAULT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "product_id" BIGINT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "identifier" VARCHAR(255) DEFAULT '';
UPDATE "iot_thing_model" SET "identifier" = '' WHERE "identifier" IS NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "identifier" SET NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "identifier" DROP DEFAULT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "type" TEXT DEFAULT '';
UPDATE "iot_thing_model" SET "type" = '' WHERE "type" IS NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "type" SET NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "access_mode" VARCHAR(255);
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "data_type" VARCHAR(255);
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "unit" VARCHAR(255);
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "event_spec" TEXT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "service_spec" TEXT;
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "property_spec" TEXT;
ALTER TABLE "iot_thing_model" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "product_id" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "access_mode" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "data_type" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "unit" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "event_spec" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "service_spec" DROP NOT NULL;
ALTER TABLE "iot_thing_model" ALTER COLUMN "property_spec" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_threshold_config" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_threshold_config" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "alert_rule_name" VARCHAR(255);
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "device_id" BIGINT DEFAULT 0;
UPDATE "iot_threshold_config" SET "device_id" = 0 WHERE "device_id" IS NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "device_id" SET NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "device_id" DROP DEFAULT;
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "warning_label" VARCHAR(255);
ALTER TABLE "iot_threshold_config" ADD COLUMN IF NOT EXISTS "cacle" TEXT DEFAULT '';
UPDATE "iot_threshold_config" SET "cacle" = '' WHERE "cacle" IS NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "cacle" SET NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "cacle" DROP DEFAULT;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "alert_rule_name" DROP NOT NULL;
ALTER TABLE "iot_threshold_config" ALTER COLUMN "warning_label" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_malfunction" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_malfunction" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "order_no" VARCHAR(255);
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "fault_type" VARCHAR(255) DEFAULT '';
UPDATE "iot_malfunction" SET "fault_type" = '' WHERE "fault_type" IS NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_type" SET NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_type" DROP DEFAULT;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "device_id" BIGINT;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "fault_location" VARCHAR(255) DEFAULT '';
UPDATE "iot_malfunction" SET "fault_location" = '' WHERE "fault_location" IS NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_location" SET NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_location" DROP DEFAULT;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "urgent_status" VARCHAR(255) DEFAULT '';
UPDATE "iot_malfunction" SET "urgent_status" = '' WHERE "urgent_status" IS NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "urgent_status" SET NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "urgent_status" DROP DEFAULT;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "fault_description" VARCHAR(255);
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "image_file_ids" VARCHAR(255);
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "video_file_ids" VARCHAR(255);
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "reporting_time" TIMESTAMP;
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "reporter_id" BIGINT;
ALTER TABLE "iot_malfunction" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "order_no" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "device_id" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_description" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "image_file_ids" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "video_file_ids" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "reporting_time" DROP NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "reporter_id" DROP NOT NULL;
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_repair_task" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_repair_task" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "task_status" INTEGER;
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "malfunction_id" BIGINT;
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "assignee_id" BIGINT;
ALTER TABLE "iot_repair_task" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "task_status" DROP NOT NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "malfunction_id" DROP NOT NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "assignee_id" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "id" BIGINT NOT NULL;
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "create_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_repair_task_record" SET "create_time" = CURRENT_TIMESTAMP WHERE "create_time" IS NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "create_time" SET NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "create_time" DROP DEFAULT;
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "update_time" TIMESTAMP;
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "updater" BIGINT;
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "creator" BIGINT;
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "deleted" INTEGER DEFAULT 0;
UPDATE "iot_repair_task_record" SET "deleted" = 0 WHERE "deleted" IS NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "deleted" SET NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "deleted" DROP DEFAULT;
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "tenant_id" BIGINT;
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "remark" VARCHAR(255);
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "repair_task_id" BIGINT;
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "operator_id" BIGINT;
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "status" INTEGER;
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "handle_content" VARCHAR(255);
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "handle_file_ids" VARCHAR(255);
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "repair_images" VARCHAR(255);
ALTER TABLE "iot_repair_task_record" ADD COLUMN IF NOT EXISTS "handle_time" TIMESTAMP;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "update_time" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "updater" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "creator" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "tenant_id" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "remark" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "repair_task_id" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "operator_id" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "status" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "handle_content" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "handle_file_ids" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "repair_images" DROP NOT NULL;
ALTER TABLE "iot_repair_task_record" ALTER COLUMN "handle_time" DROP NOT NULL;
ALTER TABLE "device_category_mapping" ADD COLUMN IF NOT EXISTS "device_id" BIGINT NOT NULL;
ALTER TABLE "device_category_mapping" ADD COLUMN IF NOT EXISTS "iot_device_category_do_id" BIGINT NOT NULL;
ALTER TABLE "patrol_route_do_route_point_mapping" ADD COLUMN IF NOT EXISTS "patrol_route_do_id" BIGINT NOT NULL;
ALTER TABLE "patrol_route_do_route_point_mapping" ADD COLUMN IF NOT EXISTS "iot_patrol_point_do_id" BIGINT NOT NULL;
ALTER TABLE "patrol_task_do_patrol_point_mapping" ADD COLUMN IF NOT EXISTS "patrol_task_do_id" BIGINT NOT NULL;
ALTER TABLE "patrol_task_do_patrol_point_mapping" ADD COLUMN IF NOT EXISTS "iot_patrol_point_do_id" BIGINT NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "uk_iot_device_device_key" ON "iot_device" ("device_key");
COMMENT ON TABLE "iot_device" IS '
 IoT 设备。
';
COMMENT ON COLUMN "iot_device"."online_time" IS '最后上线时间。 ';
COMMENT ON COLUMN "iot_device"."offline_time" IS '最后离线时间。 ';
COMMENT ON COLUMN "iot_device"."active_time" IS '设备激活时间。 ';
COMMENT ON COLUMN "iot_device"."keepalive_time" IS '心跳保活时间（秒）。 ';
COMMENT ON COLUMN "iot_device"."start_flag" IS '启动标识。 ';
COMMENT ON COLUMN "iot_device"."power_off" IS '是否断电。 ';
COMMENT ON COLUMN "iot_device"."correspond_flag" IS '对应标识。 ';
COMMENT ON COLUMN "iot_device"."limit_current" IS '限值电流。 ';
COMMENT ON COLUMN "iot_device"."capacity" IS '预计产能。 ';
COMMENT ON COLUMN "iot_device"."device_key" IS '设备唯一标识。 ';
COMMENT ON COLUMN "iot_device"."serial_number" IS '设备序列号。 ';
COMMENT ON COLUMN "iot_device"."industry_type" IS '所属行业。 ';
COMMENT ON COLUMN "iot_device"."device_family" IS '设备类别。 ';
COMMENT ON COLUMN "iot_device"."power_supply_type" IS '供电拓扑类型。 ';
COMMENT ON COLUMN "iot_device"."product_id" IS '产品。 ';
COMMENT ON COLUMN "iot_device"."area_id" IS '地区。 ';
COMMENT ON COLUMN "iot_device"."address" IS '设备详细地址。 ';
COMMENT ON COLUMN "iot_device"."config" IS '设备配置。 ';
COMMENT ON COLUMN "iot_device"."video_url" IS '视频地址。 ';
COMMENT ON COLUMN "iot_device"."image" IS '图片地址。 ';
COMMENT ON COLUMN "iot_device"."project_id" IS '
 所属项目。
';
COMMENT ON TABLE "iot_device_relation" IS '
 IoT 设备图关系。
';
COMMENT ON COLUMN "iot_device_relation"."from_device_id" IS '
 起始设备。
';
COMMENT ON COLUMN "iot_device_relation"."to_device_id" IS '
 目标设备。
';
COMMENT ON COLUMN "iot_device_relation"."relation" IS '
 关系类型。
';
COMMENT ON TABLE "iot_device_category" IS '
 设备分类。
';
COMMENT ON COLUMN "iot_device_category"."type" IS '
 分类类型。
';
COMMENT ON COLUMN "iot_device_category"."limit_current" IS '
 限值电流。
';
COMMENT ON TABLE "iot_fault_alarm" IS '
 IoT 设备故障告警记录。
';
COMMENT ON COLUMN "iot_fault_alarm"."device_id" IS '
 关联 IoT 设备。
';
COMMENT ON COLUMN "iot_fault_alarm"."rule_code" IS '
 触发规则编码。
';
COMMENT ON COLUMN "iot_fault_alarm"."rule_name" IS '
 触发规则名称。
';
COMMENT ON COLUMN "iot_fault_alarm"."alarm_level" IS '
 告警等级。
';
COMMENT ON COLUMN "iot_fault_alarm"."alarm_status" IS '
 告警状态。
';
COMMENT ON COLUMN "iot_fault_alarm"."alarm_type" IS '
 告警类型。
';
COMMENT ON COLUMN "iot_fault_alarm"."fault_type" IS '
 故障类型。
';
COMMENT ON COLUMN "iot_fault_alarm"."trigger_source" IS '
 触发来源。
';
COMMENT ON COLUMN "iot_fault_alarm"."metric_code" IS '
 指标编码。
';
COMMENT ON COLUMN "iot_fault_alarm"."metric_name" IS '
 指标名称。
';
COMMENT ON COLUMN "iot_fault_alarm"."metric_value" IS '
 实时值。
';
COMMENT ON COLUMN "iot_fault_alarm"."threshold_value" IS '
 阈值。
';
COMMENT ON COLUMN "iot_fault_alarm"."alarm_content" IS '
 告警内容。
';
COMMENT ON COLUMN "iot_fault_alarm"."alarm_time" IS '
 告警时间。
';
COMMENT ON COLUMN "iot_fault_alarm"."recover_time" IS '
 恢复时间。
';
COMMENT ON COLUMN "iot_fault_alarm"."process_status" IS '
 处理状态。
';
COMMENT ON COLUMN "iot_fault_alarm"."process_description" IS '
 处理描述。
';
COMMENT ON COLUMN "iot_fault_alarm"."processor_id" IS '
 处理人。
';
COMMENT ON COLUMN "iot_fault_alarm"."process_time" IS '
 处理时间。
';
COMMENT ON TABLE "iot_patrol_plan" IS '
 IoT 巡检计划。

 设备产生巡检计划，计划指定巡检路线和点位，按周期生成巡检任务。
';
COMMENT ON COLUMN "iot_patrol_plan"."plan_no" IS '
 计划编号。
';
COMMENT ON COLUMN "iot_patrol_plan"."plan_name" IS '
 计划名称。
';
COMMENT ON COLUMN "iot_patrol_plan"."device_id" IS '
 设备。
';
COMMENT ON COLUMN "iot_patrol_plan"."route_id" IS '
 巡检路线。
';
COMMENT ON COLUMN "iot_patrol_plan"."project_id" IS '
 项目。
';
COMMENT ON COLUMN "iot_patrol_plan"."cycle_type" IS '
 巡检周期类型，day 日、week 周、month 月。
';
COMMENT ON COLUMN "iot_patrol_plan"."cycle_value" IS '
 周期配置。
';
COMMENT ON COLUMN "iot_patrol_plan"."start_date" IS '
 巡检开始日期。
';
COMMENT ON COLUMN "iot_patrol_plan"."end_date" IS '
 巡检结束日期。
';
COMMENT ON COLUMN "iot_patrol_plan"."start_time" IS '
 巡检开始时间。
';
COMMENT ON COLUMN "iot_patrol_plan"."end_time" IS '
 巡检结束时间。
';
COMMENT ON COLUMN "iot_patrol_plan"."plan_time" IS '
 计划执行时间。
';
COMMENT ON COLUMN "iot_patrol_plan"."deadline_time" IS '
 截止时间。
';
COMMENT ON COLUMN "iot_patrol_plan"."handler_id" IS '
 处理人编号。
';
COMMENT ON COLUMN "iot_patrol_plan"."handler_name" IS '
 处理人姓名。
';
COMMENT ON COLUMN "iot_patrol_plan"."handler_mobile" IS '
 处理人联系方式。
';
COMMENT ON COLUMN "iot_patrol_plan"."last_generate_time" IS '
 最后生成任务时间。
';
COMMENT ON TABLE "iot_patrol_point" IS '
 巡检点。

 巡检点是巡检的最小执行单元，可被多条巡检路线引用。
';
COMMENT ON COLUMN "iot_patrol_point"."point_no" IS '
 巡检点编号。
';
COMMENT ON COLUMN "iot_patrol_point"."point_name" IS '
 巡检点名称。
';
COMMENT ON COLUMN "iot_patrol_point"."point_type" IS '
 巡检点类型。
';
COMMENT ON COLUMN "iot_patrol_point"."location_name" IS '
 巡检位置。
';
COMMENT ON TABLE "iot_patrol_route" IS '
 IoT 巡检路线。
';
COMMENT ON COLUMN "iot_patrol_route"."route_no" IS '
 路线编号。
';
COMMENT ON COLUMN "iot_patrol_route"."route_name" IS '
 路线名称。
';
COMMENT ON TABLE "iot_patrol_task" IS '
 IoT 巡检任务。

 巡检任务是巡检计划的一次执行实例，独立承载巡检处理状态和处理结果。
';
COMMENT ON COLUMN "iot_patrol_task"."task_no" IS '
 巡检任务编号。
';
COMMENT ON COLUMN "iot_patrol_task"."title" IS '
 巡检任务标题。
';
COMMENT ON COLUMN "iot_patrol_task"."project_id" IS '
 项目。
';
COMMENT ON COLUMN "iot_patrol_task"."device_id" IS '
 设备。
';
COMMENT ON COLUMN "iot_patrol_task"."plan_time" IS '
 计划时间。
';
COMMENT ON COLUMN "iot_patrol_task"."deadline_time" IS '
 截止时间。
';
COMMENT ON COLUMN "iot_patrol_task"."handler_id" IS '
 处理人编号。
';
COMMENT ON COLUMN "iot_patrol_task"."handler_name" IS '
 处理人姓名。
';
COMMENT ON COLUMN "iot_patrol_task"."handler_mobile" IS '
 处理人电话。
';
COMMENT ON COLUMN "iot_patrol_task"."handle_content" IS '
 处理内容。
';
COMMENT ON COLUMN "iot_patrol_task"."handle_file_ids" IS '
 处理文件编号 JSON。
';
COMMENT ON COLUMN "iot_patrol_task"."handle_time" IS '
 处理时间。
';
COMMENT ON COLUMN "iot_patrol_task"."patrol_route_id" IS '
 巡检路线。
';
COMMENT ON COLUMN "iot_patrol_task"."patrol_plan_id" IS '
 巡检计划。
';
COMMENT ON COLUMN "iot_patrol_task"."location_name" IS '
 当前位置名称。
';
COMMENT ON TABLE "iot_maintenance_plan" IS '
 IoT 保养计划。

 保养计划是设备保养业务的根对象，用于维护周期、负责人、项目清单和保养要求。
';
COMMENT ON COLUMN "iot_maintenance_plan"."device_id" IS '
 设备。
';
COMMENT ON COLUMN "iot_maintenance_plan"."maintenance_type" IS '
 保养类型，字典：iot_maintenance_type。
';
COMMENT ON COLUMN "iot_maintenance_plan"."period_days" IS '
 保养周期，单位：天。
';
COMMENT ON COLUMN "iot_maintenance_plan"."plan_status" IS '
 保养计划状态。
';
COMMENT ON COLUMN "iot_maintenance_plan"."handler_id" IS '
 负责人。
';
COMMENT ON COLUMN "iot_maintenance_plan"."item_checklist" IS '
 保养项目清单。
';
COMMENT ON COLUMN "iot_maintenance_plan"."tools" IS '
 所需工具与配件。
';
COMMENT ON COLUMN "iot_maintenance_plan"."standard" IS '
 保养标准。
';
COMMENT ON COLUMN "iot_maintenance_plan"."notice" IS '
 注意事项。
';
COMMENT ON COLUMN "iot_maintenance_plan"."last_generate_time" IS '
 最后生成记录时间。
';
COMMENT ON TABLE "iot_maintenance_record" IS '
 IoT 保养记录。

 保养记录是保养计划的一次执行流水，保留当次计划要求和执行结果。
';
COMMENT ON COLUMN "iot_maintenance_record"."maintenance_plan_id" IS '
 保养计划。
';
COMMENT ON COLUMN "iot_maintenance_record"."planned_time" IS '
 计划保养时间。
';
COMMENT ON COLUMN "iot_maintenance_record"."complete_time" IS '
 保养完成时间。
';
COMMENT ON COLUMN "iot_maintenance_record"."item_checklist" IS '
 保养项目清单。
';
COMMENT ON COLUMN "iot_maintenance_record"."tools" IS '
 所需工具与配件。
';
COMMENT ON COLUMN "iot_maintenance_record"."standard" IS '
 保养标准。
';
COMMENT ON COLUMN "iot_maintenance_record"."notice" IS '
 注意事项。
';
COMMENT ON COLUMN "iot_maintenance_record"."maintenance_result" IS '
 保养情况。
';
COMMENT ON COLUMN "iot_maintenance_record"."record_status" IS '
 保养状态。
';
COMMENT ON COLUMN "iot_maintenance_record"."duration_seconds" IS '
 本次保养耗时，单位：秒。
';
COMMENT ON COLUMN "iot_maintenance_record"."images" IS '
 保养图片。
';
COMMENT ON TABLE "iot_product" IS '
 IoT 产品。
';
COMMENT ON COLUMN "iot_product"."product_key" IS '
 产品标识。
';
COMMENT ON COLUMN "iot_product"."category_id" IS '
 产品分类。
';
COMMENT ON COLUMN "iot_product"."manufacturer" IS '
 厂家。
';
COMMENT ON COLUMN "iot_product"."model" IS '
 型号。
';
COMMENT ON COLUMN "iot_product"."icon" IS '
 产品图标。
';
COMMENT ON COLUMN "iot_product"."description" IS '
 产品描述。
';
COMMENT ON COLUMN "iot_product"."protocol_id" IS '
 接入协议，关联协议管理实体。
';
COMMENT ON COLUMN "iot_product"."data_format" IS '
 数据格式。
';
COMMENT ON COLUMN "iot_product"."net_type" IS '
 设备联网方式。
';
COMMENT ON COLUMN "iot_product"."auth_type" IS '
 设备认证方式。
';
COMMENT ON COLUMN "iot_product"."config" IS '
 产品配置。
';
COMMENT ON COLUMN "iot_product"."state" IS '
 产品状态。
';
COMMENT ON COLUMN "iot_product"."use_scenarios" IS '
 使用场景。
';
COMMENT ON COLUMN "iot_product"."image" IS '
 产品图片。
';
COMMENT ON COLUMN "iot_product"."project_id" IS '
 所属项目。
';
COMMENT ON TABLE "iot_product_category" IS '
 IoT 产品分类。
';
COMMENT ON COLUMN "iot_product_category"."type" IS '
 分类类型。
';
COMMENT ON TABLE "iot_protocol" IS '
 协议管理。

 抽离自产品实体的协议字段，支持独立的协议管理（类型 + 协议码 + 描述/配置）。
 产品和设备通过 [protocolKey] 匹配驱动插件。
';
COMMENT ON COLUMN "iot_protocol"."protocol_type" IS '
 接入协议类型，参见 [cn.iocoder.yudao.module.iot.product.enums.EnumIotProtocolType]。
';
COMMENT ON COLUMN "iot_protocol"."protocol_key" IS '
 协议解析码，驱动插件通过此码匹配协议。
';
COMMENT ON COLUMN "iot_protocol"."config" IS '
 协议描述/配置（JSON）。
';
COMMENT ON TABLE "iot_rule_engine_rule" IS '
 IoT 规则引擎规则。
';
COMMENT ON COLUMN "iot_rule_engine_rule"."rule_name" IS '
 规则名称。
';
COMMENT ON COLUMN "iot_rule_engine_rule"."trigger_when" IS '
 触发表达式。
';
COMMENT ON COLUMN "iot_rule_engine_rule"."disable_when" IS '
 禁用表达式。
';
COMMENT ON TABLE "iot_thing_model" IS '
 IoT 产品物模型。
';
COMMENT ON COLUMN "iot_thing_model"."product_id" IS '
 产品。
';
COMMENT ON COLUMN "iot_thing_model"."identifier" IS '
 功能标识。
';
COMMENT ON COLUMN "iot_thing_model"."type" IS '
 功能类型。
';
COMMENT ON COLUMN "iot_thing_model"."access_mode" IS '
 属性。
';
COMMENT ON COLUMN "iot_thing_model"."data_type" IS '
 数据类型。
';
COMMENT ON COLUMN "iot_thing_model"."unit" IS '
 单位。
';
COMMENT ON COLUMN "iot_thing_model"."event_spec" IS '
 事件配置。
';
COMMENT ON COLUMN "iot_thing_model"."service_spec" IS '
 服务配置。
';
COMMENT ON COLUMN "iot_thing_model"."property_spec" IS '
 属性配置。
';
COMMENT ON TABLE "iot_threshold_config" IS '
 阈值配置
';
COMMENT ON COLUMN "iot_threshold_config"."alert_rule_name" IS '
 告警规则名称。
';
COMMENT ON COLUMN "iot_threshold_config"."warning_label" IS '
 告警标签。
';
COMMENT ON COLUMN "iot_threshold_config"."cacle" IS '
 同比环比统计属性。
';
COMMENT ON TABLE "iot_malfunction" IS '
  故障上报(维修管理)。

 设备产生故障后上报，故障处理完成即维修完成。
';
COMMENT ON COLUMN "iot_malfunction"."order_no" IS '
 工单号。
  ';
COMMENT ON COLUMN "iot_malfunction"."fault_type" IS '故障类型。 ';
COMMENT ON COLUMN "iot_malfunction"."device_id" IS '设备（关联到产生故障的设备）。 ';
COMMENT ON COLUMN "iot_malfunction"."fault_location" IS '故障位置。 ';
COMMENT ON COLUMN "iot_malfunction"."urgent_status" IS '紧急状态。 ';
COMMENT ON COLUMN "iot_malfunction"."fault_description" IS '故障描述。 ';
COMMENT ON COLUMN "iot_malfunction"."image_file_ids" IS '上报图片文件编号 JSON。 ';
COMMENT ON COLUMN "iot_malfunction"."video_file_ids" IS '上报视频文件编号 JSON。 ';
COMMENT ON COLUMN "iot_malfunction"."reporting_time" IS '上报时间。 ';
COMMENT ON COLUMN "iot_malfunction"."reporter_id" IS '上报人。 ';
COMMENT ON TABLE "iot_repair_task" IS '
 IoT 维修任务。

 维修任务是维修人员的工作待办，有独立的状态生命周期。
 移动端故障上报会按维修人员展开为多条维修任务，PC 端也可以直接新增维修任务。
 故障上报仅表示移动端可见的上报来源，不承载维修处理历史。
';
COMMENT ON COLUMN "iot_repair_task"."task_status" IS '任务状态，由关联维修任务状态计算得出。 ';
COMMENT ON COLUMN "iot_repair_task"."malfunction_id" IS '故障上报来源，PC 手动新增维修任务时为空。 ';
COMMENT ON COLUMN "iot_repair_task"."assignee_id" IS '维修人员。 ';
COMMENT ON TABLE "iot_repair_task_record" IS '
 IoT 维修任务处理记录。

 每次接单、处理、转派、完成等动作都追加一条记录，用于保留维修历史。
';
COMMENT ON COLUMN "iot_repair_task_record"."repair_task_id" IS '维修任务。 ';
COMMENT ON COLUMN "iot_repair_task_record"."operator_id" IS '操作人员。 ';
COMMENT ON COLUMN "iot_repair_task_record"."status" IS '处理状态。 ';
COMMENT ON COLUMN "iot_repair_task_record"."handle_content" IS '处理内容。 ';
COMMENT ON COLUMN "iot_repair_task_record"."handle_file_ids" IS '处理文件编号 JSON。 ';
COMMENT ON COLUMN "iot_repair_task_record"."repair_images" IS '维修图片（JSON 数组）。 ';
COMMENT ON COLUMN "iot_repair_task_record"."handle_time" IS '处理时间。 ';
