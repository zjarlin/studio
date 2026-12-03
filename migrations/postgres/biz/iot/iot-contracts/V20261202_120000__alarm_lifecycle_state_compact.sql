-- 告警生命周期状态机收敛为三态：ACTIVE / ACKNOWLEDGED / RECOVERED。
-- 旧设计里的 PENDING（去抖）/ FIRING（已触发）/ RECOVERING（恢复观察）在 TS 侧
-- 没有任何生产者（全仓只读不写），保留只会让前端出现永远走不到的状态；一并移除。
-- 现在由规则引擎在 createAlarm 时写 ACTIVE，acknowledge 写 ACKNOWLEDGED，
-- recover 写 RECOVERED（并把兼容列 alarm_status 同步为 RECOVERED）。

-- 已恢复/已关闭的历史告警落终态。
UPDATE "iot_fault_alarm"
   SET "lifecycle_state" = 'RECOVERED'
 WHERE ("lifecycle_state" IS NULL OR "lifecycle_state" IN ('PENDING', 'FIRING', 'RECOVERING'))
   AND "alarm_status" IN ('RECOVERED', 'CLOSED');

-- 其余历史告警（含从未写过 lifecycle_state 的）落活动态。
UPDATE "iot_fault_alarm"
   SET "lifecycle_state" = 'ACTIVE'
 WHERE "lifecycle_state" IS NULL OR "lifecycle_state" IN ('PENDING', 'FIRING', 'RECOVERING');

-- alarm_status 是字典口径的兼容镜像；活动态缺值时补齐。
UPDATE "iot_fault_alarm"
   SET "alarm_status" = 'ACTIVE'
 WHERE "alarm_status" IS NULL AND "lifecycle_state" = 'ACTIVE';
