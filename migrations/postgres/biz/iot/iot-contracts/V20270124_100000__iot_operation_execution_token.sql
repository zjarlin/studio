-- `iot_operation` 的执行令牌：选主换届时收口遗留在途指令，避免重复下发。
--
-- ## 缺陷
--
-- 领取只把 `state` 从 PENDING 改成 RUNNING，终态回写也只按主键匹配。执行者
-- 在「设备已经写成功、结果还没写回」的时间窗内退出时，记录停在 RUNNING；
-- 新任期会把所有 RUNNING 无条件排回 PENDING，于是同一条写指令被再下发一次。
-- 现场可能因此收到两次同样的控制命令，而记录里看不出发生过两次。
--
-- ## 修法
--
-- 1. 领取时写入一次性 `execution_token`；终态回写必须同时匹配
--    `state = 'RUNNING'` 与这个令牌。迟到的结果只能失败，不能覆盖别人的结论。
-- 2. 新任期把遗留 RUNNING 收口为 `INTERRUPTED`（由应用层在持锁时执行），
--    不排回 PENDING。该状态表示「设备侧是否生效无法确认」，需要人工核对。
--
-- 令牌只用来判定「这一次领取」的归属，不承担任何鉴权语义；它随行保存在同一张
-- 操作记录里，不使用数据库函数生成，避免 PG / SQLite 两边取值不同。
ALTER TABLE iot_operation ADD COLUMN IF NOT EXISTS execution_token TEXT;

COMMENT ON COLUMN iot_operation.execution_token IS '本次领取的一次性执行令牌；终态回写按 RUNNING + 令牌匹配，换届收口后迟到结果不能覆盖 INTERRUPTED。';

-- 选主换届只需要找出仍在途的行；部分索引让这条收口语句不扫历史记录。
CREATE INDEX IF NOT EXISTS idx_iot_operation_running
    ON iot_operation (id) WHERE state = 'RUNNING';
