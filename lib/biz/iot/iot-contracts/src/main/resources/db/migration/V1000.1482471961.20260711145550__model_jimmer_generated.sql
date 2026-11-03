ALTER TABLE "iot_maintenance_task" ADD COLUMN IF NOT EXISTS "handle_content" JSONB;
COMMENT ON COLUMN "iot_maintenance_task"."handle_content" IS '
 本次保养执行的清单项（从 itemChecklist 中勾选的项）。
';
