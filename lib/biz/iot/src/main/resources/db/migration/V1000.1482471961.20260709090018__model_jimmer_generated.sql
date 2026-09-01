ALTER TABLE "iot_repair_task" DROP COLUMN IF EXISTS "repair_order_no";
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "repair_order_no" VARCHAR(255);
COMMENT ON COLUMN "iot_malfunction"."repair_order_no" IS '
 维修工单号。
  ';
