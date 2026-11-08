-- 组件是「一种协议 + 一个物模型」的可复用定义（如 Modbus 电表、Modbus 三色灯）。
-- 组件库属于租户，不挂在某个产品或设备下；产品成套清单与设备装配都只引用组件标识。
CREATE TABLE IF NOT EXISTS iot_component_catalog (
    id BIGINT PRIMARY KEY REFERENCES iot_node(id),
    component_key TEXT NOT NULL,
    title TEXT NOT NULL,
    protocol_configuration TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_component_catalog_key ON iot_component_catalog(component_key);

-- 装配实例记录它引用的组件定义；key/title/protocol 由组件库派生，不再由用户手填。
ALTER TABLE iot_component_instance ADD COLUMN IF NOT EXISTS catalog_id BIGINT;
ALTER TABLE iot_component_instance ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT FALSE;
