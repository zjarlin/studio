ALTER TABLE "iot_malfunction" DROP COLUMN IF EXISTS "repair_order_no";
ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "order_no" VARCHAR(255);
COMMENT ON COLUMN "iot_malfunction"."order_no" IS '
 工单号。
  ';
