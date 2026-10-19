-- 桌面端 SQLite 与 PostgreSQL 保持同一契约：JOINED 继承子表需要 deleted 列，
-- 否则运行时创建巡检任务/保养任务/维修任务/故障上报会因缺少 deleted 列失败。
ALTER TABLE iot_patrol_task ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE iot_maintenance_task ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE iot_repair_task ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE iot_malfunction ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
