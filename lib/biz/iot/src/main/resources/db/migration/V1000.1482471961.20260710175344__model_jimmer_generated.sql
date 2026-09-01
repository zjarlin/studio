ALTER TABLE "iot_maintenance_plan" DROP COLUMN IF EXISTS "handler_id";
ALTER TABLE "iot_maintenance_plan" DROP COLUMN IF EXISTS "plan_status";
CREATE TABLE IF NOT EXISTS "iot_maintenance_task" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "maintenance_plan_id" BIGINT,
  "handler_name" VARCHAR(255),
  "handler_mobile" VARCHAR(255),
  "planned_time" TIMESTAMP NOT NULL,
  "item_checklist" JSONB NOT NULL,
  "tools" VARCHAR(255),
  "standard" VARCHAR(255),
  "notice" VARCHAR(255),
  "task_status" TEXT,
  PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "iot_maintenance_task_record" (
  "id" BIGINT NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "maintenance_task_id" BIGINT,
  "operator_id" BIGINT,
  "task_status" TEXT,
  "handle_content" VARCHAR(255),
  "handle_time" TIMESTAMP NOT NULL,
  "maintenance_result" VARCHAR(255),
  "duration_seconds" BIGINT,
  "images" JSONB,
  PRIMARY KEY ("id")
);
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "handler_mobile" VARCHAR(255);
ALTER TABLE "iot_maintenance_plan" ADD COLUMN IF NOT EXISTS "handler_name" VARCHAR(255);
COMMENT ON TABLE "iot_maintenance_plan" IS '
 IoT 保养计划。

 保养计划是设备保养业务的规则模板，用于维护周期、负责人、项目清单和保养要求。
';
COMMENT ON COLUMN "iot_maintenance_plan"."handler_mobile" IS '
 负责人联系方式。
';
COMMENT ON COLUMN "iot_maintenance_plan"."handler_name" IS '
 负责人。
';
COMMENT ON COLUMN "iot_maintenance_plan"."last_generate_time" IS '
 最后生成任务时间。
';
COMMENT ON TABLE "iot_maintenance_task" IS '
 IoT 保养任务。

 保养任务由保养计划按周期展开生成，表示某一次具体要执行的保养。
';
COMMENT ON COLUMN "iot_maintenance_task"."handler_mobile" IS '
 负责人联系方式。 
';
COMMENT ON COLUMN "iot_maintenance_task"."handler_name" IS '
 负责人。
';
COMMENT ON COLUMN "iot_maintenance_task"."item_checklist" IS '
 保养项目清单。
';
COMMENT ON COLUMN "iot_maintenance_task"."maintenance_plan_id" IS '
 保养计划。
';
COMMENT ON COLUMN "iot_maintenance_task"."notice" IS '
 注意事项。
';
COMMENT ON COLUMN "iot_maintenance_task"."planned_time" IS '
 计划保养时间。
';
COMMENT ON COLUMN "iot_maintenance_task"."standard" IS '
 保养标准。
';
COMMENT ON COLUMN "iot_maintenance_task"."task_status" IS '
 保养任务状态。
';
COMMENT ON COLUMN "iot_maintenance_task"."tools" IS '
 所需工具与配件。
';
COMMENT ON TABLE "iot_maintenance_task_record" IS '
 IoT 保养任务记录。

 保养任务记录用于保存任务状态流转和处理日志。
';
COMMENT ON COLUMN "iot_maintenance_task_record"."duration_seconds" IS '
 本次保养耗时，单位：秒。
';
COMMENT ON COLUMN "iot_maintenance_task_record"."handle_content" IS '
 处理说明。
';
COMMENT ON COLUMN "iot_maintenance_task_record"."handle_time" IS '
 操作时间。
';
COMMENT ON COLUMN "iot_maintenance_task_record"."images" IS '
 保养图片。
';
COMMENT ON COLUMN "iot_maintenance_task_record"."maintenance_result" IS '
 保养情况。
';
COMMENT ON COLUMN "iot_maintenance_task_record"."maintenance_task_id" IS '
 保养任务。
';
COMMENT ON COLUMN "iot_maintenance_task_record"."operator_id" IS '
 操作人。
';
COMMENT ON COLUMN "iot_maintenance_task_record"."task_status" IS '
 流转后的任务状态。
';
