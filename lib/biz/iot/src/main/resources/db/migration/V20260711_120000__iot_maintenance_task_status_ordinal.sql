-- 保养任务状态列从 NAME 策略枚举改为 ORDINAL 策略枚举
-- old: EnumMaintenanceTaskStatus (PENDING=0/PROCESSING=1/COMPLETED=2/OVERDUE=3)
-- new: EnumIotWorkOrderStatus (0=待办/1=进行中/2=已完成/3=已逾期/4=已取消)

DO $$
DECLARE
    current_data_type TEXT;
BEGIN
    SELECT data_type
    INTO current_data_type
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'iot_maintenance_task'
      AND column_name = 'task_status';

    IF current_data_type IS DISTINCT FROM 'integer' THEN
        EXECUTE $sql$
            UPDATE iot_maintenance_task
            SET task_status = CASE task_status
                WHEN 'PENDING' THEN '0'
                WHEN 'PROCESSING' THEN '1'
                WHEN 'COMPLETED' THEN '2'
                WHEN 'OVERDUE' THEN '3'
                ELSE task_status
            END
            WHERE task_status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'OVERDUE')
        $sql$;

        EXECUTE 'ALTER TABLE iot_maintenance_task '
            || 'ALTER COLUMN task_status TYPE INTEGER USING task_status::INTEGER';
    END IF;
END $$;
