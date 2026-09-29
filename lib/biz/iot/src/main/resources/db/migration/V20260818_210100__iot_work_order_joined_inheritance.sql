-- JOINED 继承要求四个分支共用全局唯一的主键空间。
DO $$
BEGIN
    IF EXISTS (
        SELECT work_order.id
        FROM (
            SELECT id FROM iot_maintenance_task
            UNION ALL
            SELECT id FROM iot_repair_task
            UNION ALL
            SELECT id FROM iot_patrol_task
            UNION ALL
            SELECT id FROM iot_malfunction
        ) work_order
        GROUP BY work_order.id
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'IoT work-order subtype IDs overlap; JOINED inheritance migration aborted';
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS iot_work_order (
    id BIGINT NOT NULL,
    create_time TIMESTAMP NOT NULL,
    update_time TIMESTAMP,
    updater BIGINT,
    creator BIGINT,
    tenant_id BIGINT,
    deleted INTEGER NOT NULL DEFAULT 0,
    work_order_type VARCHAR(32) NOT NULL,
    PRIMARY KEY (id)
);

INSERT INTO iot_work_order (
    id, create_time, update_time, updater, creator, tenant_id, deleted, work_order_type
)
SELECT id, create_time, update_time, updater, creator, tenant_id, deleted, 'MAINTENANCE'
FROM iot_maintenance_task
UNION ALL
SELECT id, create_time, update_time, updater, creator, tenant_id, deleted, 'REPAIR'
FROM iot_repair_task
UNION ALL
SELECT id, create_time, update_time, updater, creator, tenant_id, deleted, 'PATROL'
FROM iot_patrol_task
UNION ALL
SELECT id, create_time, update_time, updater, creator, tenant_id, deleted, 'MALFUNCTION'
FROM iot_malfunction
ON CONFLICT (id) DO NOTHING;

ALTER TABLE iot_maintenance_task
    DROP CONSTRAINT IF EXISTS fk_iot_maintenance_task_work_order,
    ADD CONSTRAINT fk_iot_maintenance_task_work_order
        FOREIGN KEY (id) REFERENCES iot_work_order (id) ON DELETE CASCADE;

ALTER TABLE iot_repair_task
    DROP CONSTRAINT IF EXISTS fk_iot_repair_task_work_order,
    ADD CONSTRAINT fk_iot_repair_task_work_order
        FOREIGN KEY (id) REFERENCES iot_work_order (id) ON DELETE CASCADE;

ALTER TABLE iot_patrol_task
    DROP CONSTRAINT IF EXISTS fk_iot_patrol_task_work_order,
    ADD CONSTRAINT fk_iot_patrol_task_work_order
        FOREIGN KEY (id) REFERENCES iot_work_order (id) ON DELETE CASCADE;

ALTER TABLE iot_malfunction
    DROP CONSTRAINT IF EXISTS fk_iot_malfunction_work_order,
    ADD CONSTRAINT fk_iot_malfunction_work_order
        FOREIGN KEY (id) REFERENCES iot_work_order (id) ON DELETE CASCADE;

ALTER TABLE iot_maintenance_task
    DROP COLUMN IF EXISTS create_time,
    DROP COLUMN IF EXISTS update_time,
    DROP COLUMN IF EXISTS updater,
    DROP COLUMN IF EXISTS creator,
    DROP COLUMN IF EXISTS tenant_id,
    DROP COLUMN IF EXISTS deleted;

ALTER TABLE iot_repair_task
    DROP COLUMN IF EXISTS create_time,
    DROP COLUMN IF EXISTS update_time,
    DROP COLUMN IF EXISTS updater,
    DROP COLUMN IF EXISTS creator,
    DROP COLUMN IF EXISTS tenant_id,
    DROP COLUMN IF EXISTS deleted;

ALTER TABLE iot_patrol_task
    DROP COLUMN IF EXISTS create_time,
    DROP COLUMN IF EXISTS update_time,
    DROP COLUMN IF EXISTS updater,
    DROP COLUMN IF EXISTS creator,
    DROP COLUMN IF EXISTS tenant_id,
    DROP COLUMN IF EXISTS deleted;

ALTER TABLE iot_malfunction
    DROP COLUMN IF EXISTS create_time,
    DROP COLUMN IF EXISTS update_time,
    DROP COLUMN IF EXISTS updater,
    DROP COLUMN IF EXISTS creator,
    DROP COLUMN IF EXISTS tenant_id,
    DROP COLUMN IF EXISTS deleted;

CREATE INDEX IF NOT EXISTS idx_iot_work_order_type ON iot_work_order (work_order_type);
CREATE INDEX IF NOT EXISTS idx_iot_work_order_tenant ON iot_work_order (tenant_id);
CREATE INDEX IF NOT EXISTS idx_iot_work_order_create_time ON iot_work_order (create_time);

COMMENT ON TABLE iot_work_order IS 'IoT 工单 JOINED 继承根表。';
COMMENT ON COLUMN iot_work_order.work_order_type IS '工单类型判别值。';
