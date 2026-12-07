-- `iot_operation` 的执行令牌（判据与 PG 侧同名迁移一致）。
--
-- SQLite 不支持 `ADD COLUMN IF NOT EXISTS`，由 Flyway 版本保证只执行一次。
-- 令牌是应用层生成的 UUID 文本，双方言存储形状相同。
ALTER TABLE iot_operation ADD COLUMN execution_token TEXT;

-- 收口查询只关心 RUNNING；部分索引在 sql.js / SQLite 3.8+ 上均可用。
CREATE INDEX IF NOT EXISTS idx_iot_operation_running
    ON iot_operation (id) WHERE state = 'RUNNING';

-- 断言新列真的存在。SQLite 的 ALTER TABLE 不会因为表名拼错而报错那么清楚，
-- 与其等到采集写入，不如让迁移直接失败。
CREATE TEMP TABLE IF NOT EXISTS iot_operation_execution_token_guard (message TEXT CHECK (message IS NULL));
DELETE FROM iot_operation_execution_token_guard;

INSERT INTO iot_operation_execution_token_guard (message)
SELECT 'iot_operation 缺少 execution_token 列'
WHERE NOT EXISTS (
    SELECT 1 FROM pragma_table_info('iot_operation') WHERE name = 'execution_token'
);

DROP TABLE iot_operation_execution_token_guard;
