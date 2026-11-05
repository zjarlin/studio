-- 协议和型号点位属于组件模板；现场连接仍使用设备的连接关系。
ALTER TABLE iot_component_instance ADD COLUMN protocol_configuration TEXT;
