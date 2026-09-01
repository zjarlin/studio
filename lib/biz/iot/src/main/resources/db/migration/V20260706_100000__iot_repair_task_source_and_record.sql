ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "malfunction_id" BIGINT;
COMMENT ON COLUMN "iot_repair_task"."malfunction_id" IS '故障上报来源，PC 手动新增维修任务时为空。 ';

CREATE TABLE IF NOT EXISTS "iot_repair_task_record" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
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

COMMENT ON TABLE "iot_repair_task_record" IS 'IoT 维修任务处理记录。';
COMMENT ON COLUMN "iot_repair_task_record"."repair_task_id" IS '维修任务。 ';
COMMENT ON COLUMN "iot_repair_task_record"."operator_id" IS '操作人员。 ';
COMMENT ON COLUMN "iot_repair_task_record"."status" IS '处理状态。 ';
COMMENT ON COLUMN "iot_repair_task_record"."handle_content" IS '处理内容。 ';
COMMENT ON COLUMN "iot_repair_task_record"."handle_file_ids" IS '处理文件编号 JSON。 ';
COMMENT ON COLUMN "iot_repair_task_record"."repair_images" IS '维修图片（JSON 数组）。 ';
COMMENT ON COLUMN "iot_repair_task_record"."handle_time" IS '处理时间。 ';
