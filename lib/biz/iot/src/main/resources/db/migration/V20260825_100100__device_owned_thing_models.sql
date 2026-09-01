ALTER TABLE iot_thing_model
    ADD COLUMN IF NOT EXISTS device_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_iot_thing_model_device_id
    ON iot_thing_model(device_id);

ALTER TABLE iot_thing_model
    DROP CONSTRAINT IF EXISTS ck_iot_thing_model_single_owner;

ALTER TABLE iot_thing_model
    ADD CONSTRAINT ck_iot_thing_model_single_owner
        CHECK (product_id IS NULL OR device_id IS NULL) NOT VALID;

ALTER TABLE iot_device
    DROP COLUMN IF EXISTS tenant_id;
