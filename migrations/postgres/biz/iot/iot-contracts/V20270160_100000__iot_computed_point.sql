-- 计算点位（用已有测点算新测点）：定义与运行状态两张表。
--
-- 为什么不是「再写一行 iot_interaction_binding」：
--   * 绑定表描述的是「一个物模型属性 → 一个现场地址」，计算点没有地址，硬塞进去
--     会让所有按 readAddress 判「可采集」的路径（采集轮询、试读、TD 导出）都要
--     多一次例外判断；
--   * 计算点的输入可以引用另一个计算点、需要表达式与积分/窗口参数，这些字段
--     放进绑定表的 configuration JSON 会变成「藏在 JSON 里的第二套 schema」。
--
-- 而**样本**仍写进 iot_aggregate_latest / iot_aggregate_telemetry：计算点的
-- property_id 就是本表的 id、identifier 就是 point_key。这样实时、历史、告警
-- 三条读链路不需要任何改动就能消费计算点（它们本来就按 identifier 取值）。
--
-- 与 SQLite 的 V20270160_100000__iot_computed_point.sql 逐列对齐。

CREATE TABLE IF NOT EXISTS iot_computed_point (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    -- 所属设备节点（iot_node.id）：样本按它落库，与本表是一对多。
    device_node_id BIGINT NOT NULL,
    -- 点位键，同时是样本的 identifier、告警事实码的前半段。
    point_key TEXT NOT NULL,
    title TEXT NOT NULL,
    -- INSTANT（即时）/ INTEGRAL（积分）/ WINDOW（窗口差）
    kind TEXT NOT NULL,
    -- 表达式 AST 的 JSON 原文。存 TEXT 不存 jsonb：它只是服务端求值的输入，
    -- 从来不在 SQL 里按结构检索，改成 jsonb 只会让两种方言各多一条分支。
    expression TEXT NOT NULL,
    -- 表达式里引用到的点位键（冗余列）：按输入批量取最新值、查环都靠它。
    inputs TEXT NOT NULL,
    unit TEXT,
    -- 小数位（展示与产点取样共用）
    precision INTEGER,
    -- WINDOW 的窗口长度；INTEGRAL 的速率窗口（速率是「每小时多少」时填 3600）
    window_seconds BIGINT,
    rate_window_seconds BIGINT,
    -- 输入超过这个时长没有新值即判 STALE；空则按 3 个采集周期 / 30 秒取大者
    stale_millis BIGINT,
    -- 历史压缩精度，与点位绑定的 history_precision 同一语义
    history_precision DOUBLE PRECISION,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    revision BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_iot_computed_point_key UNIQUE (device_node_id, point_key)
);
CREATE INDEX IF NOT EXISTS idx_iot_computed_point_device
    ON iot_computed_point (device_node_id, enabled);

-- 运行状态：三类语义共用一行。积分累计值留在这里，进程重启后接着累加；
-- 窗口基线留在这里，重启后不会把「重启那一刻」当成新窗口的起点。
CREATE TABLE IF NOT EXISTS iot_computed_state (
    point_id BIGINT PRIMARY KEY,
    -- INTEGRAL：累计值（未按精度收口，收口会随轮次累积偏差）
    accumulator DOUBLE PRECISION,
    -- INTEGRAL：上一次成功积分的时刻（epoch 毫秒）
    last_source_millis BIGINT,
    -- WINDOW：当前窗口起点（epoch 毫秒，对齐到窗口边界）
    window_start_millis BIGINT,
    -- WINDOW：窗口起点时各输入的取值，JSON 对象原文
    window_baseline TEXT,
    -- WINDOW：已经产出过的窗口终点，用于防重复产出
    window_emitted_millis BIGINT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
