/**
 * 组态发布页与资产的实体声明。
 *
 * 两张表都由 Kotlin `iot-scada` 的迁移建出来（`V20261113_234500__scada_page_release.sql`
 * 与 `V20261011_230000__scada_project_assets.sql`，`project_id` 已被
 * `V20261111_180000__retire_project_dimension.sql` 摘掉）。这里**只声明列映射**，
 * 不声明索引与外键 —— 本仓的 DDL 归迁移引擎，`synchronize` 永远是 `false`，
 * 声明了也不生效，只会让人误以为「改实体就改了库」。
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
 * `tenant_id = 0` 是「随应用交付的全局版本」，只有 `home_overview` / `profile`
 * 两页会在租户没有自己的版本时回退到它。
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

/** 本包要注册进连接的实体。宿主把它拼进自己的 `setEntities` 列表。 */
export const SCADA_ASSET_ENTITIES = [IotScadaPageRelease, IotScadaAsset] as const
