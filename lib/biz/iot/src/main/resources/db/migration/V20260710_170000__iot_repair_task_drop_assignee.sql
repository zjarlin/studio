-- 维修任务不再指派固定维修人员，删除 assignee_id 字段及其外键约束。
-- 同时添加 version 乐观锁字段，防止多个维修人员同时抢占同一任务。
ALTER TABLE "iot_repair_task" DROP CONSTRAINT IF EXISTS "fk_iot_repair_task_assignee_id";
ALTER TABLE "iot_repair_task" DROP COLUMN IF EXISTS "assignee_id";
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "version" INTEGER DEFAULT 0 NOT NULL;
COMMENT ON COLUMN "iot_repair_task"."version" IS '乐观锁版本号';
