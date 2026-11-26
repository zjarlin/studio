ALTER TABLE "iot_repair_task" DROP COLUMN IF EXISTS "assignee_id";
COMMENT ON TABLE "iot_repair_task" IS '
 IoT 维修任务。

 维修任务是维修人员的工作待办，有独立的状态生命周期。
 移动端故障上报不指派维修人员，维修人员角色群体可见并认领处理，操作人即为实际处理人。
 PC 端也可以直接新增维修任务。
';
