ALTER TABLE iot_project
    ADD COLUMN IF NOT EXISTS namespace VARCHAR(255),
    ADD COLUMN IF NOT EXISTS node_type VARCHAR(100) NOT NULL DEFAULT 'PROJECT';

UPDATE iot_project
SET namespace = COALESCE(namespace, 'iot')
WHERE namespace IS NULL;
