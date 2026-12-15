-- 计算点位的样本写不进 iot_aggregate_latest：把那条过窄的外键换成「点位编号」语义。
--
-- ## 缺陷（dev 库实测，iot-worker 每 5 秒一条）
--
-- ```
-- [iot-worker] 设备 1000000000000995 的计算点求值失败：关联资源不存在或仍被使用
-- ```
--
-- 计算点的样本按 `V20270160_100000__iot_computed_point.sql` 的约定写进
-- `iot_aggregate_latest` / `iot_aggregate_telemetry`，`property_id` 取
-- `iot_computed_point.id`。但 `V20260922_100000__iot_snowflake_graph_unification.sql`
-- 第 9 段重建的外键是：
--
-- ```
-- iot_aggregate_latest_property_id_fkey  FOREIGN KEY (property_id) REFERENCES iot_node(id)
-- ```
--
-- 普通测点的 `property_id` 是 `iot_interaction_instance.id`，而那张表的主键本身
-- `REFERENCES iot_node(id)` —— 也就是说这个外键表达的是「点位是一个图节点」。
-- 计算点不在图里（它是 `iot_computed_point` 的 identity 主键），于是每一条计算样本
-- 都是 `23503`，被 `tgm-ext/backend/errors.ts` 翻成 `DatabaseReferenceError`
-- → 400「关联资源不存在或仍被使用」，一条样本都落不下来：
-- 实时值永远空着、历史曲线没有点、告警事实也没有这一项。
--
-- 而 `iot_aggregate_telemetry` **没有**这条外键 —— `V20260922` 换列时 `DROP COLUMN`
-- 把原来指向 `iot_interaction_instance(id)` 的约束一起带走了，之后没有重建。
-- 换句话说「历史表能写、最新值表不能写」不是设计，是同一次迁移留下的不对称。
--
-- ## 为什么不是「给计算点补一行 iot_node」
--
-- 那行要挂进雪花图（`from_node_id` = 设备节点、`relation = 'PROPERTY'`、槽位唯一），
-- 补完它同时就成了一条物模型属性：物模型列表、装配视图、级联选择都会多出一条
-- 没有 `readAddress` 的假属性，而「计算点不需要地址」正是 `V20270160` 拒绝把它写进
-- `iot_interaction_binding` 的原因。用图节点去满足外键，等于把缺陷挪到 UI 上。
--
-- ## 所以：这一列的语义是「点位编号」，不是一个外键能表达完的
--
-- 实时 / 历史 / 告警三条读链路都只按 `(device_node_id, identifier)` 取数
-- （`telemetry-query-service` 的 `latest()` / `historyPage()`、
-- `iot-alert` 的 `rule-fact-source-loader`），`property_id` 只在「一行属于哪个点位」
-- 这个意义上被使用，两套编号共用一列在存储层是成立的：
--
-- - 普通测点：`property_id = iot_node.id`（图节点，同时是 `iot_interaction_instance.id`）；
-- - 计算点：  `property_id = iot_computed_point.id`（identity 单增，从 1 起，
--   与雪花号 `1000000000000000+` 不同段，不会撞号）。
--
-- PostgreSQL 的 `FOREIGN KEY` 表达不了「二选一」，而触发器替身在这里**不值得**：
-- `tgm-ext` 的错误翻译层会把任何 `23503` / `P0001` 折成同一句
-- 「关联资源不存在或仍被使用」/「数据库拒绝该操作」，与本次缺陷的症状无法区分 ——
-- 再引入一个报同一句话的拒绝者，只会让下一次排查重新从这句话开始。
-- 判据留在唯一的写侧：`telemetry-store.ts` 的 `insertLatest()` / `insertHistory()`
-- 的 `property_id` 直接取自定义（`ComputedPointDefinition.id` / `bindings.id`），
-- 没有任何路径让客户端提交它。
--
-- `device_node_id` 的外键保留：那一条是「样本必须挂在一台存在的设备节点上」，
-- 与计算点无关，也不存在第二种编号。
--
-- ## SQLite 侧不动
--
-- sql.js 连接显式 `PRAGMA foreign_keys = OFF`（`tgm-ext/backend/sqlite-memory.ts`），
-- 那边这条外键从来没有生效过；为删一条惰性约束重建 158 张表里的两张，
-- 只会让交付库的末态断言与 `grm-assembly` 的表数断言一起漂移。

ALTER TABLE iot_aggregate_latest
    DROP CONSTRAINT IF EXISTS iot_aggregate_latest_property_id_fkey;

COMMENT ON COLUMN iot_aggregate_latest.property_id IS
    '点位编号：普通测点为 iot_node.id（= iot_interaction_instance.id），计算点为 iot_computed_point.id。不是外键，写入方负责取值。';

-- 守卫：先确认「这条外键确实没了」，免得在别的库里被前序迁移重新建回来时静默通过。
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'iot_aggregate_latest'::regclass
          AND conname = 'iot_aggregate_latest_property_id_fkey'
    ) THEN
        RAISE EXCEPTION 'iot_aggregate_latest_property_id_fkey 仍未删除：计算点样本会继续被 23503 拒绝';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'iot_aggregate_latest'::regclass
          AND conname = 'iot_aggregate_latest_device_node_id_fkey'
    ) THEN
        RAISE EXCEPTION 'iot_aggregate_latest_device_node_id_fkey 不在了：样本将失去设备归属校验，请检查前序迁移';
    END IF;
END $$;
