/**
 * 组态发布页、资产库与变更历史的实体声明。
 *
 * 五张表都由 Kotlin `iot-scada` / `iot-contracts` 的迁移建出来：
 *
 * | 表 | 建表迁移 |
 * | --- | --- |
 * | `iot_scada_page_release` | `V20261113_234500__scada_page_release.sql` |
 * | `iot_scada_asset` | `V20261011_230000__scada_project_assets.sql` |
 * | `iot_scada_state` | 同上，后经 `V20261011_234000` / `V20261111_180000` 两次改形 |
 * | `iot_scada_variable_latest` | `V20261012_140000__scada_variable_alarm.sql` |
 * | `iot_scada_asset_change` | `V20261013_140000` + 两条补列 + `V20261111_180000` 摘列 |
 *
 * `project_id` 已被 `V20261111_180000__retire_project_dimension.sql` 从上述各表摘掉。
 * 这里**只声明列映射**，不声明索引与外键 —— 本仓的 DDL 归迁移引擎，`synchronize`
 * 永远是 `false`，声明了也不生效，只会让人误以为「改实体就改了库」。
 *
 * `content` / `payload` 声明成 `varchar` 而不是 `simple-json`：与
 * `SystemRole.data_scope_dept_ids` 同一条实测理由 —— `simple-json` 会在写入前
 * `JSON.stringify(value)`，而这里要保证的是「PostgreSQL 的 `jsonb` 与 sql.js 的
 * `TEXT` 收同一份**原文**」，编码/解码留在 service 里显式做。
 *
 * `id` / `revision` / `published_at` 都是 `BIGINT`。实体类型只影响 `find()` 那条
 * 路径，本包所有读都走 `CAST(... AS TEXT)` 投影（见 `page-repository.ts`）——
 * 因为 sql.js 把 `bigint` 交成 JS `number`，实测空库 + 真实图元种子下
 * `SELECT id FROM iot_scada_asset` 回来 42 行只有 1 个不同的 id（
 * `681511170000003200`），19 位雪花号在驱动层就被舍成同一个 double。
 */
import { defineEntity } from '@zjarlin/entity-model/backend'

/**
 * `iot_scada_page_release` —— 发布快照，按 `(tenant_id, code, revision)` 追加。
 *
 * `tenant_id = 0` 是「随应用交付的全局版本」：任何页面只要租户自己没有发布过，
 * 就回退到它同 code 的那一版。**不按页面标识白名单** —— 哪些页面随应用交付是
 * 库里的数据（`tenant_id = 0` 的行），不是源码里的常量。
 *
 * 三个主键列都要声明成 `primary`：TypeORM 在建元数据时对**每个**实体都要求
 * 「至少一个主键列」，缺了直接抛 `Entity "IotScadaPageRelease" does not have a
 * primary column`（实测：只声明列不声明主键，`setEntities()` 当场失败，一个用例
 * 都跑不起来）。它**不会**因此生成 DDL —— 本仓的 `synchronize` 永远是 `false`，
 * 表由 Kotlin 的迁移建。声明主键的唯一作用是让元数据合法，并让「这张表的主键是
 * 那三列」这件事在模型里可读。
 */
export const IotScadaPageRelease = defineEntity(
  'IotScadaPageRelease',
  'iot_scada_page_release',
  [],
  {
    tenantId: { type: 'bigint', primary: true },
    code: { type: 'varchar', primary: true },
    revision: { type: 'bigint', primary: true },
    name: { type: 'varchar' },
    screenCode: { type: 'varchar' },
    publishedAt: { type: 'bigint' },
    operatorId: { type: 'bigint', nullable: true },
    payload: { type: 'varchar' },
  },
)

/**
 * `iot_scada_asset` —— 组态资产（画面 / 图元 / 变量 / 函数 / 大屏 / 流程 / 脚本 / 接口）。
 *
 * 本包只读它的一小块：发布快照里缺失的**图元定义**（历史快照把内置图元留在了
 * 前端代码里，迁移种入库之后必须按引用补齐，否则老页面画不出来）。
 */
export const IotScadaAsset = defineEntity(
  'IotScadaAsset',
  'iot_scada_asset',
  [],
  {
    id: { type: 'bigint', primary: true },
    tenantId: { type: 'bigint' },
    code: { type: 'varchar' },
    name: { type: 'varchar' },
    kind: { type: 'varchar' },
    content: { type: 'varchar' },
    revision: { type: 'bigint' },
    createTime: { type: 'varchar' },
    updateTime: { type: 'varchar', nullable: true },
    deleted: { type: 'integer' },
  },
)

/**
 * `iot_scada_state` —— 每租户一份组态运行配置 + 运行租约。
 *
 * 列形状取自 `V20261011_230000__scada_project_assets.sql`（建表）+
 * `V20261011_234000__scada_variable_runtime.sql`（补运行列）+
 * `V20261111_180000__retire_project_dimension.sql`（整表重建成 `tenant_id` 单主键，
 * 并补上 `enabled` / `interval_millis` / `lease_until` 等列的最终顺序）。
 *
 * 三个「布尔」列在 SQLite 是 `BOOLEAN`（0/1），在 PostgreSQL 是 `boolean`。
 * 声明成 `boolean` 让 TypeORM 在 PG 上正确走 `WHERE enabled = true`，而在 sql.js 上
 * 由驱动把 `true`/`false` 折成 1/0 —— 本包只在 `view()` 里读，写侧未迁。
 */
export const IotScadaState = defineEntity(
  'IotScadaState',
  'iot_scada_state',
  [],
  {
    tenantId: { type: 'bigint', primary: true },
    revision: { type: 'bigint' },
    layout: { type: 'varchar' },
    enabled: { type: 'boolean' },
    intervalMillis: { type: 'bigint' },
    historyEnabled: { type: 'boolean' },
    retentionDays: { type: 'integer' },
    nextRunAt: { type: 'bigint' },
    runToken: { type: 'varchar', nullable: true },
    leaseUntil: { type: 'bigint' },
    lastRunAt: { type: 'bigint', nullable: true },
    lastError: { type: 'varchar', nullable: true },
  },
)

/**
 * `iot_scada_variable_latest` —— 每个位号最后一次采样的结果。
 *
 * `alarm` / `alarm_limit` / `alarm_level` 是 `V20261012_140000__scada_variable_alarm.sql`
 * 补的。它们**由计算提交时判定并持久化**，读侧只取值、不重算 ——
 * Kotlin `view()` 的注释写着同一条理由：回差要以上一次持久化的状态为基准，
 * 查询时重算会得到与提交时不同的结论。
 *
 * `value` 是 `TEXT`（存 JSON 原文）：PG 侧同名表列是 `JSONB`，但**这一列在两个方言上
 * 都以字符串进实体**，因为读侧要交给 service 显式 `JSON.parse` —— 让驱动自动解
 * 会让「`"1"` 与 `1` 谁是数字」变成方言差异。
 */
export const IotScadaVariableLatest = defineEntity(
  'IotScadaVariableLatest',
  'iot_scada_variable_latest',
  [],
  {
    assetId: { type: 'bigint', primary: true },
    tenantId: { type: 'bigint' },
    configurationRevision: { type: 'bigint' },
    sampledAt: { type: 'bigint', nullable: true },
    recordedAt: { type: 'bigint' },
    value: { type: 'varchar', nullable: true },
    quality: { type: 'varchar' },
    error: { type: 'varchar', nullable: true },
    alarm: { type: 'varchar' },
    alarmLimit: { type: 'double precision', nullable: true },
    alarmLevel: { type: 'varchar', nullable: true },
  },
)

/**
 * `iot_scada_asset_change` —— 资产变更历史（追加式审计）。
 *
 * 列序与形状取自三条迁移的**最终**结果：
 *
 * | 迁移 | 变化 |
 * | --- | --- |
 * | `V20261013_140000__scada_asset_change_history.sql` | 建表（含 `project_id`） |
 * | `V20261013_180000__scada_asset_change_digest.sql` | 补 `digest` / `content_bytes` |
 * | `V20261014_200000__scada_asset_change_snapshot.sql` | 补 `content_snapshot` |
 * | `V20261111_180000__retire_project_dimension.sql` | **摘掉 `project_id`** |
 *
 * 所以这里**没有** `projectId`：声明一个已被删掉的列会让 `INSERT` 生成
 * `insert into iot_scada_asset_change (… project_id …)`，而两种方言的报错都是
 * 驱动层的 `no such column` / `42703`，看不出根因是「实体比表老一版」。
 *
 * `changedAt` 声明成 `varchar` 而不是时间类型：写入侧用的是 SQL 的
 * `CURRENT_TIMESTAMP`（SQLite 给 `'2026-11-26 08:21:17'` 文本、PostgreSQL 给
 * `timestamptz`），本包只**写不读**，让驱动去解释时间类型只会给两种方言两种形状。
 *
 * `action` 声明成 `varchar`（不是枚举）：CHECK 约束
 * `action IN ('CREATE','UPDATE','DELETE')` 在库里，本包只发这三个值。
 */
export const IotScadaAssetChange = defineEntity(
  'IotScadaAssetChange',
  'iot_scada_asset_change',
  [],
  {
    id: { type: 'bigint', primary: true },
    assetId: { type: 'bigint' },
    tenantId: { type: 'bigint' },
    code: { type: 'varchar' },
    name: { type: 'varchar' },
    kind: { type: 'varchar' },
    action: { type: 'varchar' },
    revision: { type: 'bigint' },
    operatorId: { type: 'bigint', nullable: true },
    changedAt: { type: 'varchar' },
    digest: { type: 'varchar', nullable: true },
    contentBytes: { type: 'integer', nullable: true },
    contentSnapshot: { type: 'varchar', nullable: true },
  },
)

/**
 * `iot_scada_variable_history` —— 位号采样历史（追加式，按保留天数裁旧）。
 *
 * 建表迁移是 `V20261011_234000__scada_variable_runtime.sql`，`project_id` 随后被
 * `V20261111_180000__retire_project_dimension.sql` 摘掉 —— 所以这里**没有**
 * `projectId`（声明一个已删的列会让 `INSERT` 生成 `no such column`）。
 *
 * 这张表由**采集写入**（`ScadaRuntimeStore.complete()` 那一支，未迁），本包只读它：
 * `GET /history` 是变量历史面板唯一的数据来源。读侧三条判据都与它有关 ——
 * 时间窗是**左闭右开**（`recorded_at >= ? AND recorded_at < ?`）、排序是
 * `recorded_at DESC, id DESC`、且要按 `asset_id` 先确认归属。
 *
 * `error` 在 Kotlin 的响应里叫 `message`：那是「这一次采样为什么失败」，与
 * `quality`（`GOOD`/`BAD`）是两件事，改名会破坏前端契约。
 */
export const IotScadaVariableHistory = defineEntity(
  'IotScadaVariableHistory',
  'iot_scada_variable_history',
  [],
  {
    id: { type: 'bigint', primary: true },
    assetId: { type: 'bigint' },
    tenantId: { type: 'bigint' },
    configurationRevision: { type: 'bigint' },
    sampledAt: { type: 'bigint', nullable: true },
    recordedAt: { type: 'bigint' },
    // 与 `latest.value` 同一条口径：两个方言都以字符串进实体，`JSON.parse` 留在 service。
    value: { type: 'varchar', nullable: true },
    quality: { type: 'varchar' },
    error: { type: 'varchar', nullable: true },
  },
)

/** 本包要注册进连接的实体。宿主把它拼进自己的 `setEntities` 列表。 */
export const SCADA_ASSET_ENTITIES = [
  IotScadaPageRelease,
  IotScadaAsset,
  IotScadaState,
  IotScadaVariableLatest,
  IotScadaVariableHistory,
  IotScadaAssetChange,
] as const
