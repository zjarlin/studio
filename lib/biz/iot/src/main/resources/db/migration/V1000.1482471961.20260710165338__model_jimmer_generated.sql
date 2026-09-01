ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "device_family";
ALTER TABLE "iot_repair_task" ADD COLUMN IF NOT EXISTS "version" INTEGER DEFAULT 0;
UPDATE "iot_repair_task" SET "version" = 0 WHERE "version" IS NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "version" SET NOT NULL;
ALTER TABLE "iot_repair_task" ALTER COLUMN "version" DROP DEFAULT;
COMMENT ON TABLE "iot_repair_task" IS '
 IoT 维修任务。

 维修任务是维修人员的工作待办，有独立的状态生命周期。
 移动端故障上报不指派维修人员，维修人员角色群体可见并认领处理，操作人即为实际处理人。
 PC 端也可以直接新增维修任务。
 乐观锁由 BaseVersion 提供。
';
