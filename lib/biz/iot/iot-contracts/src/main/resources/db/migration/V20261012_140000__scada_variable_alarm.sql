-- 位号报警状态随最新值持久化：报警限来自位号定义，回差基准取上一次判定结果。
ALTER TABLE iot_scada_variable_latest ADD COLUMN alarm VARCHAR(16) NOT NULL DEFAULT 'NORMAL';
ALTER TABLE iot_scada_variable_latest ADD COLUMN alarm_limit DOUBLE PRECISION;
ALTER TABLE iot_scada_variable_latest ADD COLUMN alarm_level VARCHAR(16);
