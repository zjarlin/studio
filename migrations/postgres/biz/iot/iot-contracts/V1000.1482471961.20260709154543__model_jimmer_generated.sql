ALTER TABLE "iot_repair_task" DROP COLUMN IF EXISTS "status";
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "task_status" INTEGER;
COMMENT ON COLUMN "iot_repair_task"."task_status" IS '任务状态，由关联维修任务状态计算得出。 ';
