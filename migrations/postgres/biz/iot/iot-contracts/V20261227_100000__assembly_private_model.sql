-- 私有能力：产品/设备自己定义、不进模型库的 WoT 片段。
--
-- 为什么单独一列而不是复用 protocol_configuration 或塞进组件：
--   1. `iot_model_document` 的每一行都是「有版本、可被别的产品复用、删除前查引用」的
--      租户资产；私有能力是「只属于这一台、改了不许影响别人」的部分。混进模型库会让
--      一次现场微调变成一次全租户可见的版本发布，也会在下拉里堆出只被一台设备用过的条目。
--   2. 组件是「一种协议 + 一个物模型」的复用单元，自带前缀；私有能力的键与本体模型
--      同处一个命名空间、不带前缀，点位/告警/组态按完整标识对齐，塞进组件会多一层不该有的前缀。
--   3. `protocol_configuration` 只有点位模板（地址/倍率），没有 schema；能力定义与点位
--      是两件事，合并会让「换协议」连带清掉能力定义。
ALTER TABLE iot_assembly_state ADD COLUMN IF NOT EXISTS private_model TEXT;
COMMENT ON COLUMN iot_assembly_state.private_model IS '私有能力 WoT 片段（properties/actions/events 三段），键不带前缀；无私有能力时为 NULL。';
