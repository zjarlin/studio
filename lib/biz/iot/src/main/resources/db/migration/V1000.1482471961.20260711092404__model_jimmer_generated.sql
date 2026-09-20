ALTER TABLE "iot_maintenance_task" ADD COLUMN IF NOT EXISTS "complete_time" TIMESTAMP;
ALTER TABLE "iot_maintenance_task" ADD COLUMN IF NOT EXISTS "completed_by" BIGINT;
ALTER TABLE "iot_maintenance_task" ADD COLUMN IF NOT EXISTS "duration_seconds" BIGINT;
ALTER TABLE "iot_maintenance_task" ADD COLUMN IF NOT EXISTS "images" JSONB;
ALTER TABLE "iot_maintenance_task" ADD COLUMN IF NOT EXISTS "maintenance_result" VARCHAR(255);
COMMENT ON COLUMN "iot_maintenance_task"."complete_time" IS '
 保养完成时间。
';
COMMENT ON COLUMN "iot_maintenance_task"."completed_by" IS '
 完成人。保养任务完成时的操作人。
';
COMMENT ON COLUMN "iot_maintenance_task"."duration_seconds" IS '
 本次保养耗时，单位：秒。
';
COMMENT ON COLUMN "iot_maintenance_task"."handler_mobile" IS '
 负责人联系方式。
';
COMMENT ON COLUMN "iot_maintenance_task"."images" IS '
 保养图片。
';
COMMENT ON COLUMN "iot_maintenance_task"."maintenance_result" IS '
 保养情况。
';
