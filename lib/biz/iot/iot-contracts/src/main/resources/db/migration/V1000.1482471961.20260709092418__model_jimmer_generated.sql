ALTER TABLE "iot_malfunction" DROP COLUMN IF EXISTS "task_status";
ALTER TABLE "iot_repair_task" DROP COLUMN IF EXISTS "handle_content";
ALTER TABLE "iot_repair_task" DROP COLUMN IF EXISTS "handle_file_ids";
ALTER TABLE "iot_repair_task" DROP COLUMN IF EXISTS "handle_time";
ALTER TABLE "iot_repair_task" DROP COLUMN IF EXISTS "repair_images";
