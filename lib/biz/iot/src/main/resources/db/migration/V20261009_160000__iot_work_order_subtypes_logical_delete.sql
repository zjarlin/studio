-- 工单 JOINED 继承根表 iot_work_order 使用 BaseDeleted（deleted 逻辑删除列）。
-- Jimmer 在插入子类型实体时会把根表的 deleted 列一并下发到子表 INSERT，
-- 但历史迁移 V20260818_210100 移除了子表的 deleted 列，导致运行时创建工单子类型
-- （巡检任务、保养任务、维修任务、故障上报）全部失败：
--   column "deleted" of relation "iot_patrol_task" does not exist
-- 这里把逻辑删除列补回各子表，与根表保持一致，恢复运行时创建能力。
-- 列表与详情查询仍以根表 deleted 为逻辑删除依据，子表列仅承载继承插入。

ALTER TABLE iot_patrol_task
    ADD COLUMN IF NOT EXISTS deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE iot_maintenance_task
    ADD COLUMN IF NOT EXISTS deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE iot_repair_task
    ADD COLUMN IF NOT EXISTS deleted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE iot_malfunction
    ADD COLUMN IF NOT EXISTS deleted INTEGER NOT NULL DEFAULT 0;

COMMENT ON COLUMN iot_patrol_task.deleted IS '逻辑删除标识，随 JOINED 继承根表写入。';
COMMENT ON COLUMN iot_maintenance_task.deleted IS '逻辑删除标识，随 JOINED 继承根表写入。';
COMMENT ON COLUMN iot_repair_task.deleted IS '逻辑删除标识，随 JOINED 继承根表写入。';
COMMENT ON COLUMN iot_malfunction.deleted IS '逻辑删除标识，随 JOINED 继承根表写入。';
