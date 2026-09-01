ALTER TABLE "iot_maintenance_task" ALTER COLUMN "task_status" DROP DEFAULT;
ALTER TABLE "iot_maintenance_task"
  ALTER COLUMN "task_status" TYPE INTEGER
  USING CASE
  WHEN "task_status" IS NULL OR btrim("task_status"::text) = '' THEN NULL
  WHEN btrim("task_status"::text) ~ '^[+-]?[0-9]+$' THEN btrim("task_status"::text)::INTEGER
  ELSE NULL
END;
