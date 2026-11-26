CREATE TABLE IF NOT EXISTS "iot_patrol_task" (
  "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "description" VARCHAR(255) NOT NULL DEFAULT '',
  "deleted" INTEGER NOT NULL DEFAULT 0,
  "tenant_id" BIGINT,
  "status" INTEGER NOT NULL DEFAULT 0,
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

CREATE TABLE IF NOT EXISTS "iot_patrol_point_iot_patrol_task" (
  "iot_patrol_task_id" BIGINT NOT NULL,
  "iot_patrol_point_id" BIGINT NOT NULL,
  PRIMARY KEY ("iot_patrol_task_id", "iot_patrol_point_id")
);

INSERT INTO "iot_patrol_task" (
  "create_time",
  "update_time",
  "id",
  "updater",
  "creator",
  "description",
  "deleted",
  "tenant_id",
  "status",
  "latitude",
  "longitude",
  "task_no",
  "title",
  "project_id",
  "device_id",
  "plan_time",
  "deadline_time",
  "handler_id",
  "handler_name",
  "handler_mobile",
  "handle_content",
  "handle_file_ids",
  "handle_time",
  "patrol_route_id",
  "patrol_plan_id",
  "location_name"
)
SELECT
  COALESCE("create_time", CURRENT_TIMESTAMP),
  "update_time",
  "id",
  "updater",
  "creator",
  COALESCE("description", ''),
  COALESCE("deleted", 0),
  "tenant_id",
  COALESCE("status", 0),
  "latitude",
  "longitude",
  "order_no",
  "title",
  "project_id",
  "device_id",
  "plan_time",
  "deadline_time",
  "handler_id",
  "handler_name",
  "handler_mobile",
  "handle_content",
  "handle_file_ids",
  "handle_time",
  "patrol_route_id",
  "patrol_plan_id",
  "location_name"
FROM "iot_work_order"
WHERE CAST("type" AS TEXT) IN ('3', 'PATROL')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "iot_patrol_point_iot_patrol_task" (
  "iot_patrol_task_id",
  "iot_patrol_point_id"
)
SELECT
  work_order."id",
  point_id_text::BIGINT
FROM "iot_work_order" work_order
CROSS JOIN LATERAL regexp_split_to_table(
  regexp_replace(COALESCE(work_order."patrol_point_ids", ''), '[\[\]\s"]', '', 'g'),
  ','
) point_id_text
WHERE CAST(work_order."type" AS TEXT) IN ('3', 'PATROL')
  AND point_id_text ~ '^[0-9]+$'
ON CONFLICT ("iot_patrol_task_id", "iot_patrol_point_id") DO NOTHING;

COMMENT ON TABLE "iot_patrol_task" IS 'IoT 巡检任务。';
COMMENT ON COLUMN "iot_patrol_task"."task_no" IS '巡检任务编号。 ';
COMMENT ON COLUMN "iot_patrol_task"."title" IS '巡检任务标题。 ';
COMMENT ON COLUMN "iot_patrol_task"."project_id" IS '项目。 ';
COMMENT ON COLUMN "iot_patrol_task"."device_id" IS '设备。 ';
COMMENT ON COLUMN "iot_patrol_task"."plan_time" IS '计划时间。 ';
COMMENT ON COLUMN "iot_patrol_task"."deadline_time" IS '截止时间。 ';
COMMENT ON COLUMN "iot_patrol_task"."handler_id" IS '处理人编号。 ';
COMMENT ON COLUMN "iot_patrol_task"."handler_name" IS '处理人姓名。 ';
COMMENT ON COLUMN "iot_patrol_task"."handler_mobile" IS '处理人电话。 ';
COMMENT ON COLUMN "iot_patrol_task"."handle_content" IS '处理内容。 ';
COMMENT ON COLUMN "iot_patrol_task"."handle_file_ids" IS '处理文件编号 JSON。 ';
COMMENT ON COLUMN "iot_patrol_task"."handle_time" IS '处理时间。 ';
COMMENT ON COLUMN "iot_patrol_task"."patrol_route_id" IS '巡检路线。 ';
COMMENT ON COLUMN "iot_patrol_task"."patrol_plan_id" IS '巡检计划。 ';
COMMENT ON COLUMN "iot_patrol_task"."location_name" IS '当前位置名称。 ';

ALTER TABLE IF EXISTS "iot_malfunction" DROP COLUMN IF EXISTS "work_order_id";
ALTER TABLE IF EXISTS "iot_repair_task" DROP COLUMN IF EXISTS "repair_work_order_id";
ALTER TABLE IF EXISTS "iot_maintenance_record" DROP COLUMN IF EXISTS "maintenance_work_order_id";
DROP TABLE IF EXISTS "iot_repair_work_order";
DROP TABLE IF EXISTS "iot_maintenance_work_order";
DROP TABLE IF EXISTS "iot_work_order";
