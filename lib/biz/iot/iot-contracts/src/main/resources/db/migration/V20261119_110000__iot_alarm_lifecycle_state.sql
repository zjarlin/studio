-- 告警生命周期状态机字段。
-- 保留既有 alarm_status（ACTIVE/RECOVERED）与 process_status 不动，避免破坏规则引擎/SCADA 与前端查询；
-- 新增 lifecycle_state 描述更细的状态机（PENDING/FIRING/ACKNOWLEDGED/RECOVERING）。
-- 进入告警需"持续 for"满足，退出需独立清除阈值并持续（回差），避免临界抖动。
ALTER TABLE "iot_fault_alarm"
    ADD COLUMN IF NOT EXISTS "lifecycle_state" TEXT,
    ADD COLUMN IF NOT EXISTS "firing_since" TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS "clear_since" TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS "ack_by" BIGINT,
    ADD COLUMN IF NOT EXISTS "ack_at" TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS "dedup_key" TEXT,
    ADD COLUMN IF NOT EXISTS "last_notified_at" TIMESTAMPTZ;

-- 存量 ACTIVE 告警回填为 FIRING；RECOVERED 保持 RECOVERED 语义。
UPDATE "iot_fault_alarm" SET "lifecycle_state" = 'FIRING' WHERE "lifecycle_state" IS NULL AND "alarm_status" = 'ACTIVE';
UPDATE "iot_fault_alarm" SET "lifecycle_state" = 'RECOVERED' WHERE "lifecycle_state" IS NULL;

CREATE INDEX IF NOT EXISTS idx_iot_fault_alarm_lifecycle
    ON "iot_fault_alarm" ("lifecycle_state", "dedup_key");
