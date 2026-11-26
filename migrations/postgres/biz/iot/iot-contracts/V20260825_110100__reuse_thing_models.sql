CREATE TABLE IF NOT EXISTS iot_product_thing_model (
    product_id BIGINT NOT NULL,
    thing_model_id BIGINT NOT NULL,
    PRIMARY KEY (product_id, thing_model_id)
);

CREATE INDEX IF NOT EXISTS idx_iot_product_thing_model_model
    ON iot_product_thing_model(thing_model_id);

CREATE TABLE IF NOT EXISTS iot_device_thing_model (
    device_id BIGINT NOT NULL,
    thing_model_id BIGINT NOT NULL,
    PRIMARY KEY (device_id, thing_model_id)
);

CREATE INDEX IF NOT EXISTS idx_iot_device_thing_model_model
    ON iot_device_thing_model(thing_model_id);

INSERT INTO iot_product_thing_model(product_id, thing_model_id)
SELECT product_id, id
FROM iot_thing_model
WHERE product_id IS NOT NULL
ON CONFLICT (product_id, thing_model_id) DO NOTHING;

INSERT INTO iot_device_thing_model(device_id, thing_model_id)
SELECT device_id, id
FROM iot_thing_model
WHERE device_id IS NOT NULL
ON CONFLICT (device_id, thing_model_id) DO NOTHING;

ALTER TABLE iot_thing_model
    DROP CONSTRAINT IF EXISTS ck_iot_thing_model_single_owner;

DROP INDEX IF EXISTS idx_iot_thing_model_device_id;

ALTER TABLE iot_thing_model
    DROP COLUMN IF EXISTS product_id,
    DROP COLUMN IF EXISTS device_id;
