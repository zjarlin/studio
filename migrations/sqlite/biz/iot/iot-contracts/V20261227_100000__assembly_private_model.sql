-- 私有能力：产品/设备自己定义、不进模型库的 WoT 片段。
--
-- 判据与 PG 侧同一条（见 postgres 同名迁移）：模型库的行是「有版本、可复用、查引用」的
-- 租户资产，而私有能力只属于这一台；组件自带前缀，私有能力的键与本体模型同处一个命名空间。
ALTER TABLE iot_assembly_state ADD COLUMN private_model TEXT;
