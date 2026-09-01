DROP INDEX IF EXISTS "uk_iot_device_name";
DROP INDEX IF EXISTS "uk_iot_device_category_name";
DROP INDEX IF EXISTS "uk_iot_product_name";
DROP INDEX IF EXISTS "uk_iot_protocol_name";
DROP INDEX IF EXISTS "uk_iot_thing_model_name";
ALTER TABLE "iot_malfunction" DROP COLUMN IF EXISTS "repair_task";
COMMENT ON TABLE "iot_repair_task" IS '
 IoT 维修任务。

 维修任务是维修人员的工作待办，有独立的状态生命周期。
 移动端故障上报会按维修人员展开为多条维修任务，PC 端也可以直接新增维修任务。
 故障上报仅表示移动端可见的上报来源，不承载维修处理历史。
';
