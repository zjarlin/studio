ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "repair_order_no" VARCHAR(255);
COMMENT ON COLUMN "iot_repair_task"."repair_order_no" IS '维修工单号。 ';
