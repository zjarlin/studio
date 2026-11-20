-- 与 PostgreSQL 的 V20261119_110000__iot_alarm_lifecycle_state.sql 对应。
-- SQLite 的 ALTER TABLE ... ADD COLUMN 一次只能加一列，逐条执行。
ALTER TABLE "iot_fault_alarm" ADD COLUMN "lifecycle_state" TEXT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN "firing_since" TIMESTAMP;
ALTER TABLE "iot_fault_alarm" ADD COLUMN "clear_since" TIMESTAMP;
ALTER TABLE "iot_fault_alarm" ADD COLUMN "ack_by" INTEGER;
ALTER TABLE "iot_fault_alarm" ADD COLUMN "ack_at" TIMESTAMP;
ALTER TABLE "iot_fault_alarm" ADD COLUMN "dedup_key" TEXT;
ALTER TABLE "iot_fault_alarm" ADD COLUMN "last_notified_at" TIMESTAMP;

UPDATE "iot_fault_alarm" SET "lifecycle_state" = 'FIRING' WHERE "lifecycle_state" IS NULL AND "alarm_status" = 'ACTIVE';
UPDATE "iot_fault_alarm" SET "lifecycle_state" = 'RECOVERED' WHERE "lifecycle_state" IS NULL;

CREATE INDEX IF NOT EXISTS idx_iot_fault_alarm_lifecycle
    ON "iot_fault_alarm" ("lifecycle_state", "dedup_key");
