CREATE TABLE IF NOT EXISTS "iot_work_order" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "description" VARCHAR(255),
  "deleted" INTEGER,
  "tenant_id" BIGINT,
  "status" INTEGER,
  "latitude" NUMERIC(19, 2),
  "longitude" NUMERIC(19, 2),
  "order_no" VARCHAR(255),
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
  "type" VARCHAR(255),
  "patrol_point_ids" VARCHAR(255),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "iot_maintenance_work_order" (
  "id" BIGINT NOT NULL,
  "maintenance_type" VARCHAR(255),
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "iot_repair_work_order" (
  "id" BIGINT NOT NULL,
  PRIMARY KEY ("id")
);
