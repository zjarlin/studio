/**
 * 发布页与图元的持久化。
 *
 * 所有读都走 `QueryBuilder` 的**显式 CAST 投影**，不用 `repository.find()`：
 * `iot_scada_page_release.revision` 与 `iot_scada_asset.id` 都是 `BIGINT`，
 * 而 sql.js 的驱动把它交成 JS `number`（double）。实测（本机 sql.js，
 * 空库 + 真实图元种子）：`SELECT id FROM iot_scada_asset` 回 42 行、只有 **1** 个
 * 不同的值（`681511170000003200`）—— 19 位雪花号在**离开 SQL 之前**就已经被舍成
 * 同一个 double，任何读取侧的 `String(...)` 都救不回来。`CAST(... AS TEXT)` 是唯一
 * 在两种方言上都精确的手法。
 *
 * 只有 `payload` / `content`（JSON 列）不加 CAST：它们不是数字，`CAST` 到 TEXT 在
 * PostgreSQL 上会把 `jsonb` 规范化（键序、空白都变），而发布快照的
 * 「按引用补齐后仍逐字节可复算」正是要去读的两件事。
 */
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import {
  castText,
  repoOf,
} from '@zjarlin/entity-model/backend'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import { GLOBAL_PAGE_CODES, GLOBAL_TENANT_ID } from '../shared/index.ts'
import type {
  ScadaAssetView,
  ScadaPageCurrent,
  ScadaPageRelease,
  ScadaPageSummary,
} from '../shared/index.ts'

/** 本包只需要连接的这三项：多一项就会有人「顺手」写一条裸 SQL。 */
export type ScadaAssetDbConnection = Pick<DbConnection, 'dialect' | 'manager'>

const RELEASE_ENTITY = 'IotScadaPageRelease'
const ASSET_ENTITY = 'IotScadaAsset'
const RELEASE_ALIAS = 'pr'
const ASSET_ALIAS = 'sa'

/** 一条发布行的原始投影：`payload` 是**原文**，解析在 service 里做。 */
interface ReleaseRow {
  readonly payload: unknown
}

interface SummaryRow {
  readonly tenant_id?: unknown
  readonly code: unknown
  readonly name: unknown
  readonly revision: unknown
  readonly screen_code: unknown
  readonly published_at: unknown
}

interface AssetRow {
  readonly id: unknown
  readonly code: unknown
  readonly name: unknown
  readonly kind: unknown
  readonly revision: unknown
  readonly content: unknown
}

/**
 * JSON 列在两种方言上的形状不同：PostgreSQL 的 `jsonb` 被 `pg` 解析成 JS 值，
 * sql.js 的 `TEXT` 交回字符串。**解析失败回 `null` 而不是抛**：真库里不该有坏值
 * （迁移里 `json_valid` 的 CHECK 兜着），读侧崩掉会让整个页面 500，而调用方能对
 * `null` 做「快照损坏」的处理。
 */
function jsonValueOf(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value
  }
  try {
    return JSON.parse(value) as unknown
  } catch {
    return null
  }
}

export class ScadaPageRepository {
  constructor(private readonly db: ScadaAssetDbConnection) {}

  /**
   * 租户自己的最新一版。
   *
   * `ORDER BY revision DESC LIMIT 1` 而不是 `MAX(revision)` + 二次查询：
   * 后者在两次查询之间可能插进一版，回的 payload 与 revision 会对不上。
   */
  async latestRelease(tenantId: number, code: string): Promise<ScadaPageRelease | null> {
    const row = await this.releaseQuery(RELEASE_ALIAS)
      .addSelect(`${RELEASE_ALIAS}.payload`, 'payload')
      .where(`${RELEASE_ALIAS}.tenantId = :tenantId`, { tenantId })
      .andWhere(`${RELEASE_ALIAS}.code = :code`, { code })
      .orderBy(`${RELEASE_ALIAS}.revision`, 'DESC')
      .limit(1)
      .getRawOne<ReleaseRow>()
    return row === undefined ? null : releaseOf(row.payload)
  }

  /**
   * 回退到随应用交付的全局版本（`tenant_id = 0`）。
   *
   * 排序里 `tenant_id` 优先于 `revision`：租户只要发布过自己的一版，就**不能**
   * 被全局版本更高的修订号顶回去 —— 全局那一版是「没人覆盖时用」，不是
   * 「谁新用谁」。
   */
  async latestGlobalRelease(
    tenantId: number,
    code: string,
  ): Promise<ScadaPageRelease | null> {
    const row = await this.releaseQuery(RELEASE_ALIAS)
      .addSelect(`${RELEASE_ALIAS}.payload`, 'payload')
      .where(`${RELEASE_ALIAS}.code = :code`, { code })
      .andWhere(`${RELEASE_ALIAS}.tenantId IN (:...tenants)`, { tenants: [tenantId, 0] })
      .orderBy(
        `CASE WHEN ${RELEASE_ALIAS}.tenantId = :preferred THEN 0 ELSE 1 END`,
      )
      .addOrderBy(`${RELEASE_ALIAS}.revision`, 'DESC')
      .setParameter('preferred', tenantId)
      .limit(1)
      .getRawOne<ReleaseRow>()
    return row === undefined ? null : releaseOf(row.payload)
  }

  /**
   * 当前有效版本：**每页一条**，租户自己的版本优先于全局版本。
   *
   * 这是 `resolve` 的候选集来源，语义与 Kotlin `ScadaPageStore.resolve` 的
   * `WITH ranked AS (… ROW_NUMBER() OVER (PARTITION BY code ORDER BY CASE WHEN tenant_id=? THEN 0 ELSE 1 END, revision DESC))`
   * 逐条一致，但**不用窗口函数**：`ROW_NUMBER()` 在 sql.js 1.16 上可用、
   * 在 PostgreSQL 上也当然可用，可它会让「当前版本」这件事只能在这条 SQL 里读懂；
   * 这里改成「按同样的序取全部标量行，再在 JS 里按 code 取第一条」——
   * 序相同，去重规则就相同，而标量行只有几十字节。
   *
   * 只回标量：发布快照是几百 KB 的 `payload`，Kotlin 的注释（「不把所有页面的
   * 完整 payload 传到 JVM 或浏览器」）就是这条约束的来源。`resolve` 真正需要
   * 快照的只有「按入口图纸 id 匹配」那一支，那时再按 `(tenant, code, revision)`
   * 单独取（见 {@link releaseAt}）。
   */
  async currentReleases(tenantId: number): Promise<readonly ScadaPageCurrent[]> {
    const rows = await this.releaseQuery(RELEASE_ALIAS)
      // 租户版本优先，其次才是全局版本；同一优先级里修订号大的在前。
      .addSelect(castText(RELEASE_ALIAS, 'tenantId'), 'tenant_id')
      .where(
        `(${RELEASE_ALIAS}.tenantId = :tenantId OR `
        + `(${RELEASE_ALIAS}.tenantId = :globalTenant AND ${RELEASE_ALIAS}.code IN (:...globalCodes)))`,
        { tenantId, globalTenant: GLOBAL_TENANT_ID, globalCodes: [...GLOBAL_PAGE_CODES] },
      )
      .orderBy(`CASE WHEN ${RELEASE_ALIAS}.tenantId = :preferred THEN 0 ELSE 1 END`)
      .addOrderBy(`${RELEASE_ALIAS}.code`, 'ASC')
      .addOrderBy(`${RELEASE_ALIAS}.revision`, 'DESC')
      .setParameter('preferred', tenantId)
      .getRawMany<SummaryRow>()
    const current = new Map<string, ScadaPageCurrent>()
    for (const row of rows) {
      const code = textOf(row.code)
      // 排序已经把「租户优先、修订降序」放在前面，第一条就是当前版本。
      if (current.has(code)) continue
      current.set(code, {
        tenantId: numberOf(row.tenant_id),
        summary: {
          code,
          name: textOf(row.name),
          revision: textOf(row.revision),
          screenCode: textOf(row.screen_code),
          publishedAt: numberOf(row.published_at),
        },
      })
    }
    return [...current.values()]
  }

  /**
   * 取**某一确定版本**的完整快照。
   *
   * 参数是三元组而不是「code + 最新」：`resolve` 从 {@link currentReleases} 拿到了
   * 版本号，再按「最新」查一次就可能拿到另一版（两次查询之间有人发布）。
   * 这也是为什么不用 `WHERE code IN (…) AND revision IN (…)` —— 那是叉积，
   * 会把「A 页第 1 版」和「B 页第 2 版」拼成一行不存在的组合。
   */
  async releaseAt(
    tenantId: number,
    code: string,
    revision: string,
  ): Promise<ScadaPageRelease | null> {
    const row = await this.releaseQuery(RELEASE_ALIAS)
      .addSelect(`${RELEASE_ALIAS}.payload`, 'payload')
      .where(`${RELEASE_ALIAS}.tenantId = :tenantId`, { tenantId })
      .andWhere(`${RELEASE_ALIAS}.code = :code`, { code })
      // 两边都当文本比：`revision` 是 `BIGINT`，而协议里的版本号是**十进制字符串**。
      // 直接 `= :revision` 在 PG 上要靠参数类型推断（`unknown` 会被推成 bigint），
      // 在 sql.js 上要靠 TEXT→INTEGER 的列亲和 —— 两条都对，但都依赖方言细节；
      // `CAST(... AS TEXT) = ?` 在两种方言上都是「字符串相等」这一条判据。
      .andWhere(`${castText(RELEASE_ALIAS, 'revision')} = :revision`, { revision })
      .getRawOne<ReleaseRow>()
    return row === undefined ? null : releaseOf(row.payload)
  }

  /** 发布历史摘要：只回标量，不下载历史 payload。上限 100 条（Kotlin 同口径）。 */
  async history(tenantId: number, code: string): Promise<ScadaPageSummary[]> {
    const rows = await this.releaseQuery(RELEASE_ALIAS)
      .where(`${RELEASE_ALIAS}.tenantId = :tenantId`, { tenantId })
      .andWhere(`${RELEASE_ALIAS}.code = :code`, { code })
      .orderBy(`${RELEASE_ALIAS}.revision`, 'DESC')
      .limit(100)
      .getRawMany<SummaryRow>()
    return rows.map((row) => ({
      code: textOf(row.code),
      name: textOf(row.name),
      revision: textOf(row.revision),
      screenCode: textOf(row.screen_code),
      publishedAt: numberOf(row.published_at),
    }))
  }

  /**
   * 按标识取图元定义，供历史快照补齐。
   *
   * **不按租户过滤**：图元本来就是跨租户共享的全局目录（`uk_iot_scada_global_symbol_code`
   * 是 `(code) WHERE kind='SYMBOL' AND deleted=0` 的全局唯一索引）。按租户过滤会让
   * 一个租户看不到别的租户发布过的内置图元，历史页面就画不出来。
   */
  async symbols(codes: readonly string[]): Promise<ScadaAssetView[]> {
    if (codes.length === 0) {
      return []
    }
    const rows = await repoOf<ObjectLiteral>(this.db.manager(), ASSET_ENTITY)
      .createQueryBuilder(ASSET_ALIAS)
      // 先清空默认投影，否则 `addSelect` 只是**追加**在实体全列之后，
      // 键名会变成 `sa_id` 这种前缀形状，下面的取值全部拿不到。
      .select([])
      .addSelect(castText(ASSET_ALIAS, 'id'), 'id')
      .addSelect(`${ASSET_ALIAS}.code`, 'code')
      .addSelect(`${ASSET_ALIAS}.name`, 'name')
      .addSelect(`${ASSET_ALIAS}.kind`, 'kind')
      .addSelect(castText(ASSET_ALIAS, 'revision'), 'revision')
      .addSelect(`${ASSET_ALIAS}.content`, 'content')
      .where(`${ASSET_ALIAS}.kind = :kind`, { kind: 'SYMBOL' })
      .andWhere(`${ASSET_ALIAS}.deleted = :notDeleted`, { notDeleted: 0 })
      .andWhere(`${ASSET_ALIAS}.code IN (:...codes)`, { codes: [...new Set(codes)].sort() })
      // 与 Kotlin `symbolAssets` 的 `ORDER BY name,id` 一致：补齐进来的图元顺序
      // 会直接进响应，顺序不同就不是「同一次发布同一份字节」。
      .orderBy(`${ASSET_ALIAS}.name`, 'ASC')
      .addOrderBy(`${ASSET_ALIAS}.id`, 'ASC')
      .getRawMany<AssetRow>()
    return rows.map((row) => assetOf(row)).filter((asset) => asset !== null)
  }

  /** 发布行的公共投影：编号列全部 CAST，`payload` 由调用方决定要不要加。 */
  private releaseQuery(alias: string): SelectQueryBuilder<ObjectLiteral> {
    return repoOf<ObjectLiteral>(this.db.manager(), RELEASE_ENTITY)
      .createQueryBuilder(alias)
      .select([])
      .addSelect(`${alias}.code`, 'code')
      .addSelect(`${alias}.name`, 'name')
      .addSelect(castText(alias, 'revision'), 'revision')
      .addSelect(`${alias}.screenCode`, 'screen_code')
      .addSelect(castText(alias, 'publishedAt'), 'published_at')
  }
}

/**
 * payload → 发布快照。
 *
 * 抛错而不是回 `null`：`payload` 是 `NOT NULL` 列且由本仓自己写入，读不出来
 * 说明数据真的坏了，静默回 null 会让前端显示「页面不存在」，把一次数据事故
 * 伪装成一次用户误操作。
 */
function releaseOf(payload: unknown): ScadaPageRelease {
  const parsed = jsonValueOf(payload)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('发布快照无法解析：payload 不是 JSON 对象')
  }
  const value = parsed as Partial<ScadaPageRelease> & { assets?: unknown }
  const assets = Array.isArray(value.assets)
    ? value.assets.map((entry) => assetOf(entry)).filter((asset): asset is ScadaAssetView => asset !== null)
    : []
  return {
    code: textOf(value.code),
    name: textOf(value.name),
    revision: textOf(value.revision),
    screenCode: textOf(value.screenCode),
    stateRevision: textOf(value.stateRevision),
    publishedAt: numberOf(value.publishedAt),
    assets,
  }
}

/** 快照里的单个资产。形状对不上就丢弃，交给上层按「缺定义」处理。 */
function assetOf(row: unknown): ScadaAssetView | null {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    return null
  }
  const value = row as Record<string, unknown>
  const content = jsonValueOf(value.content)
  return {
    id: textOf(value.id),
    code: textOf(value.code),
    name: textOf(value.name),
    kind: textOf(value.kind),
    revision: textOf(value.revision),
    content: content !== null && typeof content === 'object' && !Array.isArray(content)
      ? (content as Record<string, unknown>)
      : {},
  }
}

/** 非空文本列：`null` 兜底成空串，避免一行脏数据把整个响应打成 500。 */
function textOf(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

/**
 * `BIGINT` → number。
 *
 * `publishedAt` 是 epoch 毫秒，安全整数范围内（2^53 ≈ 9.0e15 ≈ 年份 285426），
 * 所以这里是**唯一**可以安全转 number 的编号列；`revision` 与 `id` 一律保持字符串。
 */
function numberOf(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}
