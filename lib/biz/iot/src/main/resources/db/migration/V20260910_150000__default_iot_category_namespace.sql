UPDATE iot_device_category
SET namespace = 'iot'
WHERE namespace IS NULL OR BTRIM(namespace) = '';

UPDATE iot_product_category
SET namespace = 'iot'
WHERE namespace IS NULL OR BTRIM(namespace) = '';

ALTER TABLE iot_device_category
    ALTER COLUMN namespace SET DEFAULT 'iot',
    ALTER COLUMN namespace SET NOT NULL;

ALTER TABLE iot_product_category
    ALTER COLUMN namespace SET DEFAULT 'iot',
    ALTER COLUMN namespace SET NOT NULL;
