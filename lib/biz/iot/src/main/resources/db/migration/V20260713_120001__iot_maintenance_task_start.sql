ALTER TABLE "iot_maintenance_task"
    ADD COLUMN IF NOT EXISTS "start_time" TIMESTAMP,
    ADD COLUMN IF NOT EXISTS "started_by" BIGINT;

COMMENT ON COLUMN "iot_maintenance_task"."start_time" IS '实际开始维保时间';
COMMENT ON COLUMN "iot_maintenance_task"."started_by" IS '维保开始人';
