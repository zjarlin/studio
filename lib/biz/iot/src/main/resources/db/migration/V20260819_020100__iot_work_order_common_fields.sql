ALTER TABLE iot_work_order
    ADD COLUMN IF NOT EXISTS order_no TEXT,
    ADD COLUMN IF NOT EXISTS title TEXT,
    ADD COLUMN IF NOT EXISTS status INTEGER,
    ADD COLUMN IF NOT EXISTS device_id BIGINT;

UPDATE iot_work_order work_order
SET order_no = task.order_no,
    title = COALESCE(
        NULLIF(BTRIM(plan.maintenance_type), ''),
        NULLIF(BTRIM(task.standard), ''),
        NULLIF(BTRIM(task.notice), '')
    ),
    status = task.task_status,
    device_id = plan.device_id
FROM iot_maintenance_task task
JOIN iot_maintenance_plan plan ON plan.id = task.maintenance_plan_id
WHERE work_order.id = task.id
  AND work_order.work_order_type = 'MAINTENANCE';

WITH malfunction_status AS (
    SELECT
        malfunction.id,
        CASE
            WHEN COUNT(repair_work_order.id) = 0 THEN 0
            WHEN COUNT(*) FILTER (WHERE repair.task_status = 2) = COUNT(repair_work_order.id) THEN 2
            WHEN COUNT(*) FILTER (WHERE repair.task_status = 4) = COUNT(repair_work_order.id) THEN 4
            WHEN COUNT(*) FILTER (WHERE repair.task_status IN (1, 3)) > 0 THEN 1
            ELSE 0
        END AS status
    FROM iot_malfunction malfunction
    LEFT JOIN iot_repair_task repair ON repair.malfunction_id = malfunction.id
    LEFT JOIN iot_work_order repair_work_order
        ON repair_work_order.id = repair.id
       AND repair_work_order.deleted = 0
    GROUP BY malfunction.id
)
UPDATE iot_work_order work_order
SET order_no = malfunction.order_no,
    title = NULLIF(BTRIM(malfunction.fault_description), ''),
    status = malfunction_status.status,
    device_id = malfunction.device_id
FROM iot_malfunction malfunction
JOIN malfunction_status ON malfunction_status.id = malfunction.id
WHERE work_order.id = malfunction.id
  AND work_order.work_order_type = 'MALFUNCTION';

UPDATE iot_work_order work_order
SET order_no = malfunction.order_no,
    title = COALESCE(
        NULLIF(BTRIM(malfunction.fault_description), ''),
        NULLIF(BTRIM(repair.remark), '')
    ),
    status = repair.task_status,
    device_id = malfunction.device_id
FROM iot_repair_task repair
LEFT JOIN iot_malfunction malfunction ON malfunction.id = repair.malfunction_id
WHERE work_order.id = repair.id
  AND work_order.work_order_type = 'REPAIR';

UPDATE iot_work_order work_order
SET order_no = patrol.task_no,
    title = patrol.title,
    status = patrol.status,
    device_id = patrol.device_id
FROM iot_patrol_task patrol
WHERE work_order.id = patrol.id
  AND work_order.work_order_type = 'PATROL';

ALTER TABLE iot_work_order
    DROP CONSTRAINT IF EXISTS chk_iot_work_order_status,
    ADD CONSTRAINT chk_iot_work_order_status
        CHECK (status IS NULL OR status BETWEEN 0 AND 4);

ALTER TABLE iot_maintenance_task
    DROP COLUMN IF EXISTS order_no,
    DROP COLUMN IF EXISTS task_status;

ALTER TABLE iot_malfunction
    DROP COLUMN IF EXISTS order_no,
    DROP COLUMN IF EXISTS task_status,
    DROP COLUMN IF EXISTS device_id;

ALTER TABLE iot_repair_task
    DROP COLUMN IF EXISTS task_status;

ALTER TABLE iot_patrol_task
    DROP COLUMN IF EXISTS task_no,
    DROP COLUMN IF EXISTS title,
    DROP COLUMN IF EXISTS status,
    DROP COLUMN IF EXISTS device_id;

CREATE INDEX IF NOT EXISTS idx_iot_work_order_order_no ON iot_work_order (order_no);
CREATE INDEX IF NOT EXISTS idx_iot_work_order_status ON iot_work_order (status);
CREATE INDEX IF NOT EXISTS idx_iot_work_order_device ON iot_work_order (device_id);

COMMENT ON COLUMN iot_work_order.order_no IS '跨工单类型统一使用的业务编号。';
COMMENT ON COLUMN iot_work_order.title IS '跨工单类型统一使用的列表标题。';
COMMENT ON COLUMN iot_work_order.status IS '工单状态，使用 IotWorkOrderStatus 的序号值。';
COMMENT ON COLUMN iot_work_order.device_id IS '工单关联设备编号。';
