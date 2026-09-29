CREATE TABLE IF NOT EXISTS iot_tag (
    id BIGINT PRIMARY KEY,
    create_time TIMESTAMP NOT NULL,
    update_time TIMESTAMP,
    updater BIGINT,
    creator BIGINT,
    deleted INTEGER NOT NULL DEFAULT 0,
    name VARCHAR(255) NOT NULL,
    tag_key VARCHAR(100) NOT NULL,
    tag_value VARCHAR(500),
    description VARCHAR(1000)
);

CREATE INDEX IF NOT EXISTS idx_iot_tag_key
    ON iot_tag (tag_key)
    WHERE deleted = 0;

CREATE TABLE IF NOT EXISTS iot_product_tag (
    product_id BIGINT NOT NULL,
    tag_id BIGINT NOT NULL,
    PRIMARY KEY (product_id, tag_id)
);

CREATE TABLE IF NOT EXISTS iot_device_tag (
    device_id BIGINT NOT NULL,
    tag_id BIGINT NOT NULL,
    PRIMARY KEY (device_id, tag_id)
);

CREATE TABLE IF NOT EXISTS iot_product_protocol (
    product_id BIGINT NOT NULL,
    protocol_id BIGINT NOT NULL,
    PRIMARY KEY (product_id, protocol_id)
);

CREATE TABLE IF NOT EXISTS iot_device_protocol (
    device_id BIGINT NOT NULL,
    protocol_id BIGINT NOT NULL,
    PRIMARY KEY (device_id, protocol_id)
);

COMMENT ON TABLE iot_tag IS '产品与设备可复用的标签定义。';
COMMENT ON COLUMN iot_tag.tag_key IS '设备标签继承与覆盖使用的稳定键。';
COMMENT ON TABLE iot_product_protocol IS '产品附加接入协议。';
COMMENT ON TABLE iot_device_protocol IS '设备自有接入协议。';
