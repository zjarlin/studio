-- 单体产品/设备的协议模板挂在“本体”，不需要为了配置一个协议而虚构组件。
ALTER TABLE iot_assembly_state ADD COLUMN protocol_configuration TEXT;
ALTER TABLE iot_assembly_state ADD COLUMN connection_id INTEGER;
