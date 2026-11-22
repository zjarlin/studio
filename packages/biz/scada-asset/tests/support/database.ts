import type { DbConnection } from '@zjarlin/platform-db/backend'
import { sqljsDriver } from '@zjarlin/platform-db/drivers'
import { SCADA_ASSET_ENTITIES } from '../../backend/index.ts'
import type { ScadaAssetView, ScadaPageRelease } from '../../shared/index.ts'

/**
 * 发布页读侧用例的**真 sql.js** 夹具。
 *
 * 两张表，DDL 逐字对齐迁移：
 * - `iot_scada_page_release` ← `iot-scada/…/migration-sqlite/V20261113_234500__scada_page_release.sql`
 * - `iot_scada_asset` ← `iot-contracts/…/migration-sqlite/V20261011_230000__scada_project_assets.sql`
 *   （经 `V20261108_170000__scada_api_asset.sql` 扩过 `kind` 的 CHECK，
 *   再经 `V20261111_180000__retire_project_dimension.sql` 摘掉 `project_id`）
 *
 * 为什么照抄而不是简化：本组用例里有一半断言与 `BIGINT` 精度有关，而
 * 「`id` 声明成 INTEGER PRIMARY KEY」与真表的亲和完全相同（SQLite 的
 * `INTEGER PRIMARY KEY` 就是 rowid 别名）；写成 `TEXT` 会让「sql.js 把 bigint
 * 交成 double」这个被测事实根本不发生，用例于是全绿、真机仍然坏。
 *
 * `content` / `payload` 在 SQLite 侧是 `TEXT`、在 PostgreSQL 侧是 `jsonb`：
 * 夹具只建 SQLite，`jsonValueOf()` 的「字符串要 parse / 已是对象直接用」两支
 * 由 `tests/page-service.test.ts` 各覆盖一次（后者直接把对象写进 payload）。
 */
const SCHEMA = `
CREATE TABLE iot_scada_page_release (
  tenant_id INTEGER NOT NULL,
  code TEXT NOT NULL,
  revision INTEGER NOT NULL,
  name TEXT NOT NULL,
  screen_code TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  operator_id INTEGER,
  payload TEXT NOT NULL,
  PRIMARY KEY (tenant_id, code, revision)
);
CREATE TABLE iot_scada_asset (
  id INTEGER PRIMARY KEY,
  tenant_id INTEGER NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  content TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  create_time TEXT NOT NULL,
  update_time TEXT,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_iot_scada_global_symbol_code ON iot_scada_asset(code)
WHERE kind='SYMBOL' AND deleted=0;
`

/** 纯内存 sql.js 连接；不挂 `location`，不会落盘。 */
export async function openScadaSqlite(): Promise<DbConnection> {
  const db = await sqljsDriver.connect({
    host: '127.0.0.1',
    port: 5432,
    database: '',
    user: '',
    password: '',
    logging: false,
    connectTimeoutMillis: 10_000,
  })
  // **必须逐条执行**：`db.query()` 走 sql.js 的 `prepare()`，它只跑串里的第一条
  // 语句、其余静默丢弃（`system-post` 的夹具注释里踩过同一次）。
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.query(trimmed)
    }
  }
  // 实体元数据必须先于任何读注册：仓库走 `manager().getRepository(名字)`，
  // 没注册时报 `No metadata for "IotScadaPageRelease"`。
  await db.setEntities([...SCADA_ASSET_ENTITIES])
  return db
}

/** 一条发布行（夹具原始形状；`payload` 是**原文**）。 */
export interface ReleaseSeedRow {
  readonly tenantId: number
  readonly code: string
  readonly revision: number
  readonly name: string
  readonly screenCode: string
  readonly publishedAt: number
  readonly assets: readonly ScadaAssetView[]
  readonly stateRevision?: string
}

/** 直接写一行发布，避免用被测接口准备夹具。 */
export async function insertRelease(db: DbConnection, row: ReleaseSeedRow): Promise<void> {
  const payload = JSON.stringify({
    code: row.code,
    name: row.name,
    revision: String(row.revision),
    screenCode: row.screenCode,
    stateRevision: row.stateRevision ?? '1',
    publishedAt: row.publishedAt,
    assets: row.assets,
  })
  await db.query(
    `INSERT INTO iot_scada_page_release
      (tenant_id, code, revision, name, screen_code, published_at, operator_id, payload)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
    [row.tenantId, row.code, row.revision, row.name, row.screenCode, row.publishedAt, payload],
  )
}

/** 一条图元/画面资产。`id` 用字符串传，夹具里不经 JS number。 */
export interface AssetSeedRow {
  readonly id: string
  readonly tenantId: number
  readonly code: string
  readonly name: string
  readonly kind: string
  readonly content: Record<string, unknown>
  readonly revision?: number
  readonly deleted?: number
}

export async function insertAsset(db: DbConnection, row: AssetSeedRow): Promise<void> {
  await db.query(
    `INSERT INTO iot_scada_asset
      (id, tenant_id, code, name, kind, content, revision, create_time, update_time, deleted)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    [
      row.id,
      row.tenantId,
      row.code,
      row.name,
      row.kind,
      JSON.stringify(row.content),
      row.revision ?? 1,
      '2026-11-20 10:00:00',
      row.deleted ?? 0,
    ],
  )
}

/**
 * 一张画面资产的内容，入口图纸就是它。
 *
 * `symbols` 是节点上按 `code` 引用的图元；`snapshotSymbols` 是自带
 * `symbolSnapshot` 的节点 —— 它们**不该**被库里的定义顶掉，所以也要能构造。
 */
export function screenContent(
  code: string,
  symbols: readonly string[] = [],
  snapshotSymbols: readonly string[] = [],
): Record<string, unknown> {
  return {
    id: code,
    name: code,
    scadaDrawing: {
      version: 1,
      width: 1024,
      height: 640,
      nodes: [
        ...symbols.map((symbol, index) => ({
          id: `${code}_${index}`,
          symbol,
          x: 0,
          y: 0,
        })),
        ...snapshotSymbols.map((symbol, index) => ({
          id: `${code}_snap_${index}`,
          symbol,
          x: 0,
          y: 0,
          // 「发布时定版」的语义：自带定义，读侧不该再补。
          symbolSnapshot: { parts: [], ports: [], signals: [] },
        })),
      ],
    },
  }
}

/** 一个画面资产（快照里与 `iot_scada_asset` 里都可复用）。 */
export function screenAsset(
  code: string,
  id: string,
  symbols: readonly string[] = [],
  snapshotSymbols: readonly string[] = [],
): ScadaAssetView {
  return {
    id,
    code,
    name: code,
    kind: 'SCREEN',
    revision: '1',
    content: screenContent(code, symbols, snapshotSymbols),
  }
}

/** 一个图元资产。 */
export function symbolAsset(code: string, id: string, revision = '1'): ScadaAssetView {
  return {
    id,
    code,
    name: code,
    kind: 'SYMBOL',
    revision,
    content: { category: '图元', parts: [], ports: [], signals: [] },
  }
}

/** 发布快照本身（`assets` 直接给）。 */
export function releaseOf(row: ReleaseSeedRow): ScadaPageRelease {
  return {
    code: row.code,
    name: row.name,
    revision: String(row.revision),
    screenCode: row.screenCode,
    stateRevision: row.stateRevision ?? '1',
    publishedAt: row.publishedAt,
    assets: row.assets,
  }
}
