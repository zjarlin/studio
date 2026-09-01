-- 保养任务状态使用 IotWorkOrderStatus 的 ORDINAL 策略持久化。
ALTER TABLE iot_maintenance_task
    ALTER COLUMN task_status TYPE INTEGER
    USING CASE btrim(task_status::TEXT)
        WHEN 'PENDING' THEN 0
        WHEN 'PROCESSING' THEN 1
        WHEN 'COMPLETED' THEN 2
        WHEN 'OVERDUE' THEN 3
        WHEN 'CANCELLED' THEN 4
        WHEN '0' THEN 0
        WHEN '1' THEN 1
        WHEN '2' THEN 2
        WHEN '3' THEN 3
        WHEN '4' THEN 4
        ELSE NULL
    END;
