-- 已提交采集事件的规则消费账本：一个 (事件, 规则版本) 只允许一个执行者占住。
--
-- 进程内派发器只能折叠同一实例的并发投递；重启、换实例、缓存淘汰后，同一
-- `iot_observed_event` 会再次执行已成功版本，重复写告警、执行记录与 outbox。
-- 这里把「哪些事件版本已经有人在做、哪些已经成功」落库，跨实例共享。
--
-- 状态机只有两态：
--   CLAIMED   —— 某个实例持有租约，正在执行；
--   COMPLETED —— 规则执行成功，永久跳过这个版本。
--
-- 失败执行不写 COMPLETED，而是删除占位释放给下一次重放；租约过期也允许另一个
-- 实例原子抢占（见 RuleStore.claimEventVersion 的 ON CONFLICT DO UPDATE）。
-- 只能承诺成功版本的至少一次执行与持久去重；通知、外部动作等副作用仍由各自
-- 幂等键兜底，不能声称精确一次。
CREATE TABLE IF NOT EXISTS iot_rule_event_consume (
    observed_event_id BIGINT NOT NULL,
    rule_version_id BIGINT NOT NULL,
    tenant_id BIGINT,
    device_node_id BIGINT,
    state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
    claim_token TEXT,
    lease_until TIMESTAMPTZ,
    consumed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (observed_event_id, rule_version_id)
);
CREATE INDEX IF NOT EXISTS idx_iot_rule_event_consume_lease
    ON iot_rule_event_consume (lease_until) WHERE state = 'CLAIMED';
CREATE INDEX IF NOT EXISTS idx_iot_rule_event_consume_time
    ON iot_rule_event_consume (consumed_at) WHERE state = 'COMPLETED';
