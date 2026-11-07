-- 单体产品/设备的协议模板挂在“本体”，不需要为了配置一个协议而虚构组件。
-- 组件（assembly component）只在产品/设备由多个可独立寻址的部件组成时使用。
ALTER TABLE iot_assembly_state ADD COLUMN IF NOT EXISTS protocol_configuration TEXT;
ALTER TABLE iot_assembly_state ADD COLUMN IF NOT EXISTS connection_id BIGINT;
COMMENT ON COLUMN iot_assembly_state.protocol_configuration IS '本体协议与型号点位模板；优先于组件模板，点位键不带前缀。';
COMMENT ON COLUMN iot_assembly_state.connection_id IS '设备本体绑定的现场连接；产品模板必须为空。';
