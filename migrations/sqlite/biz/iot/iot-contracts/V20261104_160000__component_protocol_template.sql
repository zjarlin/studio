-- 与服务端共用组件模板契约，不复制现场连接。
ALTER TABLE iot_component_instance ADD COLUMN protocol_configuration TEXT;
