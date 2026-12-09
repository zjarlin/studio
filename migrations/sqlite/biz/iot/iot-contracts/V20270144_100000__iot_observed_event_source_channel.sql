-- 为采集事件记录协议实际命中的来源通道。
--
-- MQTT 通配订阅的一条绑定会收到多个实际主题；主题不能塞进协议码 `source`，
-- 否则规则、排查界面与协议能力目录会把同一种协议拆成任意多个伪协议。
-- OPC UA 等无法用单一主题表达来源的协议保持 NULL，历史事件也不回填猜测值。
ALTER TABLE iot_observed_event ADD COLUMN source_channel TEXT;
