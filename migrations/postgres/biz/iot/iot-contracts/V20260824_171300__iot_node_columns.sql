ALTER TABLE iot_device
    ADD COLUMN IF NOT EXISTS namespace VARCHAR(255),
    ADD COLUMN IF NOT EXISTS node_type VARCHAR(100) NOT NULL DEFAULT 'DEVICE';

ALTER TABLE iot_product
    ADD COLUMN IF NOT EXISTS namespace VARCHAR(255),
    ADD COLUMN IF NOT EXISTS node_type VARCHAR(100) NOT NULL DEFAULT 'PRODUCT';

ALTER TABLE iot_device_category
    ADD COLUMN IF NOT EXISTS namespace VARCHAR(255),
    ADD COLUMN IF NOT EXISTS node_type VARCHAR(100) NOT NULL DEFAULT 'DEVICE_CATEGORY';

ALTER TABLE iot_product_category
    ADD COLUMN IF NOT EXISTS namespace VARCHAR(255),
    ADD COLUMN IF NOT EXISTS node_type VARCHAR(100) NOT NULL DEFAULT 'PRODUCT_CATEGORY';

UPDATE iot_device SET namespace = COALESCE(namespace, 'iot') WHERE namespace IS NULL;
UPDATE iot_product SET namespace = COALESCE(namespace, 'iot') WHERE namespace IS NULL;
UPDATE iot_device_category SET namespace = COALESCE(namespace, 'iot') WHERE namespace IS NULL;
UPDATE iot_product_category SET namespace = COALESCE(namespace, 'iot') WHERE namespace IS NULL;
