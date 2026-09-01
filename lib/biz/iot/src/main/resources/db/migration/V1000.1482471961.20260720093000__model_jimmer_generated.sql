ALTER TABLE "iot_maintenance_task" ADD COLUMN IF NOT EXISTS "overdue_time" TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
UPDATE "iot_maintenance_task" SET "overdue_time" = CURRENT_TIMESTAMP WHERE "overdue_time" IS NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "overdue_time" SET NOT NULL;
ALTER TABLE "iot_maintenance_task" ALTER COLUMN "overdue_time" DROP DEFAULT;
COMMENT ON COLUMN "iot_repair_task"."task_status" IS '@see  cn.iocoder.yudao.module.iot.work_order.enums.EnumIotWorkOrderStatus';
