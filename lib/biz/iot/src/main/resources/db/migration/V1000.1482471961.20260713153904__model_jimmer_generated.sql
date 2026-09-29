ALTER TABLE "iot_maintenance_task" ADD COLUMN IF NOT EXISTS "videos" JSONB;
COMMENT ON COLUMN "iot_device"."name" IS '设备名称。 ';
COMMENT ON COLUMN "iot_maintenance_task"."completed_by" IS '
 完成人。保养任务完成时的操作人 然后
';
COMMENT ON COLUMN "iot_maintenance_task"."videos" IS '
 维保视频
';
