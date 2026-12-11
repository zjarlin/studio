import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  splitModelsOfDescriptors,
  type DbDriver,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import {
  assertFixtureSchema,
  fixtureSchemaName,
  withFixtureSearchPath,
} from '@zjarlin/tgm-ext/fixture-schema'
import { SCADA_ASSET_ENTITIES } from '../../backend/index.ts'
import type { ScadaAssetView, ScadaPageRelease } from '../../shared/index.ts'

/**
 * 组态后端用例的**真 sql.js** 夹具。
 *
 * 五张表，DDL 逐字对齐迁移：
 * - `iot_scada_page_release` ← `iot-scada/…/migration-sqlite/V20261113_234500__scada_page_release.sql`
 * - `iot_scada_asset` ← `iot-contracts/…/migration-sqlite/V20261011_230000__scada_project_assets.sql`
 *   （经 `V20261108_170000__scada_api_asset.sql` 扩过 `kind` 的 CHECK，
 *   再经 `V20261111_180000__retire_project_dimension.sql` 摘掉 `project_id`）
 * - `iot_scada_asset_change` ← `V20261013_140000` + 两条补列 + `V20261111_180000` 摘列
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
-- 设备与装配节点：点表保存（PUT /variable-table）判「设备归属」时用
-- （Kotlin readDevices() 那句两表 JOIN）。这里只建 JOIN 用到的列 —— 与
-- iot_scada_* 五张表的取舍相反（那五张逐字对齐迁移），因为这两张表的其余
-- 二十几列（config、display_config、address…）与本包一个断言都无关，
-- 抄过来只会让「迁移加了一列」变成夹具的维护负担。列名与类型照迁移原文。
CREATE TABLE iot_device (
  id INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);
CREATE TABLE iot_node (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  source_type TEXT,
  source_id INTEGER,
  tenant_id INTEGER,
  archived INTEGER NOT NULL DEFAULT 0,
  UNIQUE (source_type, source_id)
);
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
  -- 两条 DEFAULT 都是迁移里的原文：revision 的 1 与 create_time 的库侧毫秒。
  -- create_time 这一条不是装饰 —— 写入路径（Kotlin persist()、TS 的
  -- insertAsset()）都不传这一列，靠的就是库默认值。夹具漏掉它时表现为
  -- NOT NULL constraint failed: iot_scada_asset.create_time，而那正是
  -- 「新建图元 500」的形状，会被误读成业务错误。
  create_time TEXT NOT NULL DEFAULT (unixepoch('subsec') * 1000),
  update_time TEXT,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_iot_scada_global_symbol_code ON iot_scada_asset(code)
WHERE kind='SYMBOL' AND deleted=0;
-- 运行态两张表：列序与形状取自 V20261011_234000__scada_variable_runtime.sql
-- 经 V20261111_180000__retire_project_dimension.sql（摘 project_id、state 整表重建）
-- 与 V20261012_140000__scada_variable_alarm.sql（补三个告警列）之后的最终形态。
CREATE TABLE iot_scada_state (
  tenant_id INTEGER NOT NULL PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  layout TEXT NOT NULL DEFAULT '{}',
  enabled BOOLEAN NOT NULL DEFAULT false,
  interval_millis BIGINT NOT NULL DEFAULT 1000,
  history_enabled BOOLEAN NOT NULL DEFAULT true,
  retention_days INTEGER NOT NULL DEFAULT 30,
  next_run_at BIGINT NOT NULL DEFAULT 0,
  run_token VARCHAR(36),
  lease_until BIGINT NOT NULL DEFAULT 0,
  last_run_at BIGINT,
  last_error TEXT
);
CREATE TABLE iot_scada_variable_latest (
  asset_id BIGINT PRIMARY KEY,
  tenant_id BIGINT NOT NULL,
  configuration_revision BIGINT NOT NULL,
  sampled_at BIGINT,
  recorded_at BIGINT NOT NULL,
  value TEXT,
  quality VARCHAR(32) NOT NULL,
  error TEXT,
  alarm VARCHAR(16) NOT NULL DEFAULT 'NORMAL',
  alarm_limit REAL,
  alarm_level VARCHAR(16)
);
-- 变更历史：列序是三条迁移叠加之后的**最终**结果
-- （V20261013_140000 建表 → _180000 补 digest/content_bytes →
--  _200000 补 content_snapshot → V20261111_180000 摘掉 project_id）。
-- 这里也**不写** project_id：写了会让「实体声明与实际表差一列」这件事在夹具里
-- 被掩盖，而那正是本组用例要防的形态。
CREATE TABLE iot_scada_asset_change (
  id INTEGER PRIMARY KEY,
  asset_id INTEGER NOT NULL,
  tenant_id INTEGER NOT NULL,
  code VARCHAR(80) NOT NULL,
  name VARCHAR(80) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  action VARCHAR(16) NOT NULL,
  revision INTEGER NOT NULL,
  operator_id INTEGER,
  changed_at TIMESTAMP NOT NULL,
  digest VARCHAR(32),
  content_bytes INTEGER,
  content_snapshot TEXT,
  CONSTRAINT iot_scada_asset_change_action CHECK (action IN ('CREATE', 'UPDATE', 'DELETE'))
);
-- 采样历史：列序取自 V20261011_234000__scada_variable_runtime.sql 经
-- V20261111_180000__retire_project_dimension.sql 摘掉 project_id 之后的形态。
-- 这张表由**采集写入**（未迁），本包只读 —— 所以夹具只负责建表与塞行。
CREATE TABLE iot_scada_variable_history (
  id INTEGER PRIMARY KEY,
  asset_id INTEGER NOT NULL,
  tenant_id INTEGER NOT NULL,
  configuration_revision INTEGER NOT NULL,
  sampled_at INTEGER,
  recorded_at INTEGER NOT NULL,
  value TEXT,
  quality VARCHAR(32) NOT NULL,
  error TEXT
);
CREATE INDEX idx_scada_history_asset_time ON iot_scada_variable_history(asset_id,recorded_at,id);
`

/**
 * PostgreSQL 的同列集合版本。
 *
 * 三处**必须**与 sql.js 那份不同，都是真库的硬约束（与 `system-auth` /
 * `system-foundation` 的夹具同一条实测账）：
 *
 * - `id BIGINT`：19 位雪花编号装不进 `INTEGER`（`value out of range for type integer`）；
 * - `enabled / history_enabled BOOLEAN`：PG 上必须是真 `boolean`，否则「传布尔参数」
 *   会报 `column is boolean but expression is integer` —— 而 `configure()` 正好
 *   要绑 `input.enabled`；
 * - `value JSONB`：生产库上这一列是 `JSONB`（`V20261012_140000` 之后的形状），
 *   夹具若写 `TEXT` 就会漏掉「`pg` 把 jsonb 解析成对象、sql.js 交回字符串」
 *   那条两方言差异（`jsonValueOf()` 的两支）。
 *
 * 每个用例前都 `DROP TABLE`：PG 是**持久**的，不清表会让重跑的行数翻倍。
 * 反过来说 sql.js 那份不需要（每次都是新的内存库）。
 */
const POSTGRES_SCHEMA: readonly string[] = [
  'DROP TABLE IF EXISTS iot_scada_page_release',
  'DROP TABLE IF EXISTS iot_node',
  'DROP TABLE IF EXISTS iot_device',
  'DROP TABLE IF EXISTS iot_scada_variable_latest',
  'DROP TABLE IF EXISTS iot_scada_variable_history',
  'DROP TABLE IF EXISTS iot_scada_asset_change',
  'DROP TABLE IF EXISTS iot_scada_asset',
  'DROP TABLE IF EXISTS iot_scada_state',
  `CREATE TABLE iot_device (
    id BIGINT PRIMARY KEY,
    deleted INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE iot_node (
    id BIGINT PRIMARY KEY,
    kind TEXT NOT NULL,
    source_type TEXT,
    source_id BIGINT,
    tenant_id BIGINT,
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (source_type, source_id)
  )`,
  `CREATE TABLE iot_scada_page_release (
    tenant_id BIGINT NOT NULL,
    code VARCHAR(80) NOT NULL,
    revision BIGINT NOT NULL,
    name VARCHAR(100) NOT NULL,
    screen_code VARCHAR(80) NOT NULL,
    published_at BIGINT NOT NULL,
    operator_id BIGINT,
    payload JSONB NOT NULL,
    PRIMARY KEY (tenant_id, code, revision)
  )`,
  `CREATE TABLE iot_scada_asset (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(80) NOT NULL,
    name VARCHAR(100) NOT NULL,
    kind VARCHAR(16) NOT NULL,
    content JSONB NOT NULL,
    revision BIGINT NOT NULL DEFAULT 1,
    -- 默认值照迁移原文（V20261011_230000 的 DEFAULT CURRENT_TIMESTAMP）：
    -- 写入路径（Kotlin persist() / TS insertAsset()）都不传这一列，靠的就是它。
    -- 漏掉的表现是 23502 null value in column "create_time" —— 而那正是
    -- 「新建画面 500」的形状，会被误读成业务错误。
    create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time TIMESTAMP,
    deleted INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE UNIQUE INDEX uk_iot_scada_global_symbol_code ON iot_scada_asset(code)
    WHERE kind='SYMBOL' AND deleted=0`,
  `CREATE TABLE iot_scada_state (
    tenant_id BIGINT NOT NULL PRIMARY KEY,
    revision BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0),
    layout TEXT NOT NULL DEFAULT '{}',
    enabled BOOLEAN NOT NULL DEFAULT false,
    interval_millis BIGINT NOT NULL DEFAULT 1000,
    history_enabled BOOLEAN NOT NULL DEFAULT true,
    retention_days INTEGER NOT NULL DEFAULT 30,
    next_run_at BIGINT NOT NULL DEFAULT 0,
    run_token VARCHAR(36),
    lease_until BIGINT NOT NULL DEFAULT 0,
    last_run_at BIGINT,
    last_error TEXT
  )`,
  `CREATE TABLE iot_scada_variable_latest (
    asset_id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    configuration_revision BIGINT NOT NULL,
    sampled_at BIGINT,
    recorded_at BIGINT NOT NULL,
    value JSONB,
    quality VARCHAR(32) NOT NULL,
    error TEXT,
    alarm VARCHAR(16) NOT NULL DEFAULT 'NORMAL',
    alarm_limit DOUBLE PRECISION,
    alarm_level VARCHAR(16)
  )`,
  `CREATE TABLE iot_scada_variable_history (
    id BIGINT PRIMARY KEY,
    asset_id BIGINT NOT NULL,
    tenant_id BIGINT NOT NULL,
    configuration_revision BIGINT NOT NULL,
    sampled_at BIGINT,
    recorded_at BIGINT NOT NULL,
    value JSONB,
    quality VARCHAR(32) NOT NULL,
    error TEXT
  )`,
  `CREATE INDEX idx_scada_history_asset_time ON iot_scada_variable_history(asset_id,recorded_at,id)`,
  `CREATE TABLE iot_scada_asset_change (
    id BIGINT PRIMARY KEY,
    asset_id BIGINT NOT NULL,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(80) NOT NULL,
    name VARCHAR(80) NOT NULL,
    kind VARCHAR(16) NOT NULL,
    action VARCHAR(16) NOT NULL,
    revision BIGINT NOT NULL,
    operator_id BIGINT,
    changed_at TIMESTAMP NOT NULL,
    digest VARCHAR(32),
    content_bytes INTEGER,
    content_snapshot TEXT,
    CONSTRAINT iot_scada_asset_change_action CHECK (action IN ('CREATE', 'UPDATE', 'DELETE'))
  )`,
]

/**
 * 五张表 → ts-grm 描述符。
 *
 * 描述符从 `SCADA_ASSET_ENTITIES` **投影**而不是在夹具里手写列名：手写会与装配层
 * 注册的那一份漂移，而漂移的症状是「用例里对、真应用 500」。生产路径上这五张表
 * 由宿主 `backend-ts/src/app/grm-models.ts` 的 `grmDescriptors()` 用同一份
 * `SCADA_ASSET_ENTITIES` 注册。
 *
 * `splitModelsOfDescriptors()` 会把 `IotScadaPageRelease`（复合主键
 * `tenant_id + code + revision`）登记描述符但**跳过建模型** —— 与装配层逐字相同
 * （`EXPECTED_UNREGISTERED` 里就写着它），于是「发布行只能走 `selects()`」这件事
 * 在夹具里也是真的，不是靠注释说明。
 */
export const SCADA_DESCRIPTORS: readonly ModelDescriptor[] = SCADA_ASSET_ENTITIES.map(grmModelOf)

/** 一条 ts-grm 连接 + 它的回收函数（`AppDatabase` 的测试版）。 */
export interface ScadaDatabase {
  readonly db: Db
  dispose(): Promise<void>
}

/**
 * 打开一个**纯内存** sql.js 库并把它接进 ts-grm，然后建 `SCHEMA` 里的五张表。
 *
 * ## 为什么夹具本身也换了 ORM
 *
 * 迁移前这里是 `platform-db` 的 `sqljsDriver.connect()` + `db.setEntities(…)`
 * （TypeORM 元数据）。被测仓库已经不再 import TypeORM，夹具若还绑着它会造成两种假象：
 *
 * 1. 「测试全绿」里有一半语句走的是**另一条**连接上的另一套命名规则 ——
 *    `db.query('INSERT INTO iot_scada_asset …')` 成功并不证明
 *    `db.queries('IotScadaAsset')` 找得到那张表；
 * 2. 删 `typeorm` 依赖时夹具先红，而这与「功能包迁完了吗」是两件事，混在一起
 *    会让人以为还有业务代码在用 TypeORM。
 *
 * ## 四个顺序点不能换
 *
 * 1. `root.plugin(Db, …)` 时就要给 `naming`：表名/列名例外挂在**命名策略**上
 *    （`intervalMillis → interval_millis`），晚给会得到 `no such column: intervalMillis`；
 * 2. `registerModels()` 必须在 `ready()` **之前**：`ready()` 会
 *    `createGlobalFilterManager(entities())` 建一次过滤器快照；
 * 3. `ready()` 必须在任何 `client()` / `transaction()` 之前，否则报
 *    `tgm-ext: 过滤器尚未初始化，装配层必须先 await db.ready()`；
 * 4. 建表语句**逐条**执行：sql.js 的 `prepare()` 只执行串里的第一条，其余静默丢弃
 *    （`system-post` 的夹具注释里踩过同一次）。
 *
 * 第 5 点：端口在构造时就对描述符校验投影属性名（`tgm-ext/backend/query.ts`），
 * 所以建表必须在第一次 `db.queries()` 之前 —— 本函数返回时两者都已完成。
 */
export async function openScadaSqlite(): Promise<ScadaDatabase> {
  const raw = createMemoryDatabase().native
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: {
      sqlJsDatabase: raw,
      naming: namingOverridesOfDescriptors(SCADA_DESCRIPTORS),
    },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(SCADA_DESCRIPTORS)
  db.registerModels('scada-asset-tests', models)
  await db.ready()
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) await db.connection().query(trimmed)
  }
  return {
    db,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

/**
 * PostgreSQL 夹具（`TS_PG_URL` 门控由调用方决定）。
 *
 * `postgresDriver` 由**调用方**注入，不在这里静态 import：`tgm-ext` 的根入口不含
 * `pg`（那会让浏览器产物整片失败），本夹具照装配层的同一方式显式注册驱动。
 *
 * ## 它跑在自己的 schema 里，因为清单里有**生产表名**
 *
 * `iot_node` / `iot_device` / `iot_scada_asset` 在真库里都是生产表（`iot_scada_asset`
 * 有 778 行真数据）。这份夹具与它们同 schema（`public`）时，「把 `TS_PG_URL` 指到
 * 真库跑测试」就等于删生产表 —— 2026-12-03 另一个包已经这么删过两次。隔离的做法
 * 与那两条判据在 `@zjarlin/tgm-ext/fixture-schema`，**只写一份**。
 *
 * 为什么 `scada-asset` 也需要它：本包唯一一处**只有 PG 才执行**的逻辑是
 * `lockAggregate()`（SQLite 直接 return，因为桌面宿主是单连接单实例）。
 * 只跑 sql.js 的话，那句 `pg_advisory_xact_lock(hashtextextended($1,0))`
 * 一次都不会被执行 —— 语法错、函数签名错、或者把它放在事务外，三种缺陷
 * 在 sql.js 上都是全绿。`configure()` 落的写路径正好是第一个用它的写端点。
 */
/** 每次 `openScadaPostgres()` 各用一个 schema 名（`pid` 之外再串一个序号）。 */
let fixtureSequence = 0

export async function openScadaPostgres(url: string, driver: DbDriver): Promise<ScadaDatabase> {
  const schema = fixtureSchemaName(++fixtureSequence)
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: {
      // `search_path` 只能由连接串带进去：池里的会话按需签出，`SET` 只改当前那一条。
      url: withFixtureSearchPath(url, schema),
      naming: namingOverridesOfDescriptors(SCADA_DESCRIPTORS),
    },
  })
  const db = root.grmDb
  db.useDriver(driver)
  const { models } = splitModelsOfDescriptors(SCADA_DESCRIPTORS)
  db.registerModels('scada-asset-tests', models)
  await db.ready()
  // 顺序是硬要求：建 schema、验隔离、**之后**才允许出现任何 DROP / CREATE。
  await db.connection().query(`CREATE SCHEMA IF NOT EXISTS ${schema}`)
  try {
    await assertFixtureSchema(db.connection(), schema)
  } catch (error) {
    // 守卫自己抛错时漏一条空 schema：那时 `dispose` 还没构造出来，收尾写在这里。
    await db.connection().query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => undefined)
    await fiber.dispose()
    throw error
  }
  // `pg` 的多语句 `query()` 报 `42601`（`system-tenant` 的实测账），所以逐条发。
  for (const statement of POSTGRES_SCHEMA) {
    await db.connection().query(statement)
  }
  return {
    db,
    dispose: async () => {
      // 先拆 schema 再关池：反过来的话 `DROP SCHEMA` 要重新签一条会话，而池已经关了。
      await db.connection().query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => undefined)
      await fiber.dispose()
    },
  }
}

/**
 * 走夹具连接执行一条**参数化**语句，回 `{ rows }`。
 *
 * 调用方一律写 `?` 占位符，风格由连接翻译（`$1` vs `?`）：写死风格在换驱动之后
 * 会报 `42601 syntax error`，而那条报错离「调用方传错了风格」隔着驱动层
 * （`system-auth` 夹具的实测账）。本夹具与 `system-user` 的 `support/grm.ts`
 * 是同一份实现 —— 两份都只有二十来行，抽到公共包反而会让「夹具自己的依赖」
 * 变成被测代码。
 */
export async function query<T extends object = Record<string, unknown>>(
  db: Db,
  text: string,
  params: readonly unknown[] = [],
): Promise<{ readonly rows: T[] }> {
  const result = await db.connection().query<T>(rewritePlaceholders(db, text), params)
  return { rows: result.rows }
}

/** `?` → `$n`（只在连接用 numbered 风格时）；跳过单引号串里的 `?`。 */
function rewritePlaceholders(db: Db, text: string): string {
  const conn = db.connection()
  if (conn.placeholder !== 'numbered') return text
  let index = 0
  let out = ''
  let inString = false
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]
    if (char === "'") {
      // SQL 里的 `''` 是转义后的单引号，不是串的结束 —— 连读两个。
      if (inString && text[at + 1] === "'") {
        out += "''"
        at += 1
        continue
      }
      inString = !inString
      out += char
      continue
    }
    out += char === '?' && !inString ? `$${++index}` : char
  }
  return out
}

/** 一条发布行（夹具原始形状；`payload` 是**原文**）。 */
export interface ReleaseSeedRow {
  readonly tenantId: string
  readonly code: string
  readonly revision: number
  readonly name: string
  readonly screenCode: string
  readonly publishedAt: number
  readonly assets: readonly ScadaAssetView[]
  readonly stateRevision?: string
}

/** 直接写一行发布，避免用被测接口准备夹具。 */
export async function insertRelease(db: Db, row: ReleaseSeedRow): Promise<void> {
  const payload = JSON.stringify({
    code: row.code,
    name: row.name,
    revision: String(row.revision),
    screenCode: row.screenCode,
    stateRevision: row.stateRevision ?? '1',
    publishedAt: row.publishedAt,
    assets: row.assets,
  })
  await query(
    db,
    `INSERT INTO iot_scada_page_release
      (tenant_id, code, revision, name, screen_code, published_at, operator_id, payload)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
    [row.tenantId, row.code, row.revision, row.name, row.screenCode, row.publishedAt, payload],
  )
}

/**
 * 一条变更历史。
 *
 * 六个字段都是调用方给的**字面量**（而不是从资产行推）：本组用例要摆出「同一毫秒
 * 两条记录靠 id 兜顺序」「旧行没有快照」「别的租户也有同 asset_id 的历史」这些形状，
 * 而从资产行推不出它们。
 *
 * `contentSnapshot` 传 `null` 就是「两张补列之前的旧行」—— `restorable` 与
 * `GET /changes/{changeId}` 的 409 都靠这一列区分，所以要能显式构造。
 */
export interface ChangeSeedRow {
  readonly id: string
  readonly assetId: string
  readonly tenantId: string
  readonly code: string
  readonly name: string
  readonly kind: string
  readonly action?: string
  readonly revision: number
  readonly operatorId?: number | null
  /** `yyyy-MM-dd HH:mm:ss`；两种方言都由驱动按列类型解释。 */
  readonly changedAt?: string
  readonly digest?: string | null
  readonly contentBytes?: number | null
  readonly contentSnapshot?: Record<string, unknown> | null
}

export async function insertChange(db: Db, row: ChangeSeedRow): Promise<void> {
  await query(
    db,
    `INSERT INTO iot_scada_asset_change
      (id, asset_id, tenant_id, code, name, kind, action, revision, operator_id, changed_at,
       digest, content_bytes, content_snapshot)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.assetId,
      row.tenantId,
      row.code,
      row.name,
      row.kind,
      row.action ?? 'UPDATE',
      row.revision,
      row.operatorId ?? null,
      row.changedAt ?? '2026-11-20 10:00:00',
      row.digest ?? null,
      row.contentBytes ?? null,
      row.contentSnapshot === null || row.contentSnapshot === undefined
        ? null
        : JSON.stringify(row.contentSnapshot),
    ],
  )
}

/** 一条图元/画面资产。`id` 用字符串传，夹具里不经 JS number。 */
export interface AssetSeedRow {
  readonly id: string
  readonly tenantId: string
  readonly code: string
  readonly name: string
  readonly kind: string
  readonly content: Record<string, unknown>
  readonly revision?: number
  readonly deleted?: number
}

export async function insertAsset(db: Db, row: AssetSeedRow): Promise<void> {
  await query(
    db,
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

/**
 * 一张画面的内容 —— **带绑定位号的节点与形状**（发布用例的入口图纸）。
 *
 * 与 {@link screenContent} 的差别只在「节点能不能绑位号」：发布要挑「入口图纸 +
 * 引用的图元 + 按 id 引用的位号」这三类，而 `screenContent` 只造得出图元引用。
 * 单独一个函数而不是给 `screenContent` 加参数：现有六处调用点的节点形状是
 * 「只有 symbol」，多一个可选参数会让「这次到底绑没绑位号」在调用处看不出来。
 *
 * 位号分两处给：`nodeVariables` 走 `nodes`、`shapeVariables` 走 `shapes`。
 * 分开的原因是 `drawingVariables()` 读的是 `nodes + shapes`（与 Kotlin 同一条），
 * 只造 `nodes` 就测不到「形状里绑的位号也进发布包」—— 而那正是当年漏判过的形态
 * （`drawingObjects()` 的注释：只查 `nodes` 会让只绑在管道上的位号被删掉）。
 */
export function screenWithBinding(
  code: string,
  symbols: readonly string[] = [],
  nodeVariables: readonly string[] = [],
  shapeVariables: readonly string[] = [],
): Record<string, unknown> {
  return {
    id: code,
    name: code,
    scadaDrawing: {
      version: 1,
      width: 1024,
      height: 640,
      nodes: [
        ...symbols.map((symbol, index) => ({ id: `${code}_sym_${index}`, symbol, x: 0, y: 0 })),
        ...nodeVariables.map((variableId, index) => ({
          id: `${code}_var_${index}`,
          x: 0,
          y: 0,
          binding: { variableId },
        })),
      ],
      shapes: shapeVariables.map((variableId, index) => ({
        id: `${code}_shape_${index}`,
        kind: 'pipe',
        binding: { variableId },
      })),
    },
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

/** `iot_scada_state` 一行（运行配置 + 租约）。 */
export interface StateSeedRow {
  readonly tenantId: string
  readonly revision?: number
  readonly enabled?: boolean
  readonly intervalMillis?: number
  readonly historyEnabled?: boolean
  readonly retentionDays?: number
  readonly lastRunAt?: number | null
  readonly lastError?: string | null
  /**
   * 租户布局的**原文**。缺省 `'{}'`（与迁移的列默认值同）。
   *
   * `PUT /drawings` 的「没变化」短路判的就是这一列的原样内容：夹具必须能造一份
   * 与提交里的 `layout` 结构相同（键序可以不同）的库值，否则「布局没变」那条
   * 断言永远在测「布局变了」。
   */
  readonly layout?: Record<string, unknown>
}

/** 直接写一行运行配置。默认值照迁移里的 `DEFAULT`，不照 Kotlin 的 `?: 1000` 兜底。 */
/** 一台设备（`iot_device`）与它的装配节点（`iot_node`）。 */
export interface DeviceSeedRow {
  readonly id: number
  /** 设备是否已删除（`iot_device.deleted`）。 */
  readonly deleted?: 0 | 1
  /** 装配节点是否已从树上摘下（`iot_node.archived`）。 */
  readonly archived?: boolean
  /** 装配节点的租户；`null` 表示平台级设备（所有租户都能引用）。 */
  readonly tenantId?: string | null
}

/**
 * 直接写一台设备 + 一个装配节点。
 *
 * 为什么是**两条 INSERT 一起**：点表的设备归属判据是
 * `iot_device ⋈ iot_node`（`source_type='iot_device' AND source_id=d.id`），
 * 只写 `iot_device` 的话那台设备在判定里**不存在** —— 一个「加了设备却仍然报
 * 设备不属于当前租户」的夹具会让人以为是判定写错了。
 */
export async function insertDevice(db: Db, row: DeviceSeedRow): Promise<void> {
  await query(db, 'INSERT INTO iot_device (id, deleted) VALUES (?, ?)', [row.id, row.deleted ?? 0])
  await query(
    db,
    `INSERT INTO iot_node (id, kind, source_type, source_id, tenant_id, archived)
     VALUES (?, 'DEVICE', 'iot_device', ?, ?, ?)`,
    [
      // 节点 id 只要唯一即可（真实库是雪花号；夹具里用 `设备号 + 1` 这种可读的数）。
      row.id + 1,
      row.id,
      row.tenantId === undefined ? '2002' : row.tenantId,
      row.archived ?? false ? 1 : 0,
    ],
  )
}

/** `iot_scada_variable_history` 一行（采集写入侧未迁，用例直接塞）。 */
export interface HistorySeedRow {
  readonly id: number | string
  /**
   * 位号编号。**字符串**优先：19 位雪花号过 `Number` 会被舍成另一个号
   * （`681511170000000061` → `…064`），于是夹具塞的历史行与被测查询的
   * `asset_id` 判据永远对不上 —— 而那看起来像「过滤没生效」。
   */
  readonly assetId: string | number
  readonly tenantId?: string
  readonly configurationRevision?: number | string
  readonly sampledAt?: number | null
  /** 毫秒时间戳；时间窗判据就是拿它比的。 */
  readonly recordedAt: number
  /** 用 JSON 原文写入（与生产写侧一致）。 */
  readonly value?: string | null
  readonly quality?: string
  readonly error?: string | null
}

/**
 * 直接写一行采样历史。
 *
 * `value` 收**JSON 原文**而不是 JS 值：两个方言的读法不同（PG 的 `JSONB` 被 `pg`
 * 解成对象、sql.js 的 `TEXT` 交回字符串），而服务层要收敛成同一形状。夹具若替
 * 调用方 `JSON.stringify`，就再也测不到「`1` 与 `"1"` 谁是数字」这件事。
 */
export async function insertHistory(db: Db, row: HistorySeedRow): Promise<void> {
  await query(
    db,
    `INSERT INTO iot_scada_variable_history
      (id, asset_id, tenant_id, configuration_revision, sampled_at, recorded_at, value, quality, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.assetId,
      row.tenantId ?? '2002',
      row.configurationRevision ?? 1,
      row.sampledAt ?? null,
      row.recordedAt,
      row.value ?? null,
      row.quality ?? 'GOOD',
      row.error ?? null,
    ],
  )
}

export async function insertState(db: Db, row: StateSeedRow): Promise<void> {
  await query(
    db,
    `INSERT INTO iot_scada_state
      (tenant_id, revision, layout, enabled, interval_millis, history_enabled,
       retention_days, next_run_at, run_token, lease_until, last_run_at, last_error)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, ?, ?)`,
    [
      row.tenantId,
      row.revision ?? 0,
      JSON.stringify(row.layout ?? {}),
      row.enabled ?? false ? 1 : 0,
      row.intervalMillis ?? 1000,
      row.historyEnabled ?? true ? 1 : 0,
      row.retentionDays ?? 30,
      row.lastRunAt ?? null,
      row.lastError ?? null,
    ],
  )
}

/** `iot_scada_variable_latest` 一行。`value` 用 JSON 原文写入（与生产写侧一致）。 */
export interface LatestSeedRow {
  readonly assetId: string
  readonly tenantId: string
  readonly configurationRevision: number
  readonly value?: unknown
  readonly quality?: string
  readonly sampledAt?: number | null
  readonly recordedAt?: number
  readonly error?: string | null
  readonly alarm?: string
  readonly alarmLimit?: number | null
  readonly alarmLevel?: string | null
}

export async function insertLatest(db: Db, row: LatestSeedRow): Promise<void> {
  await query(
    db,
    `INSERT INTO iot_scada_variable_latest
      (asset_id, tenant_id, configuration_revision, sampled_at, recorded_at,
       value, quality, error, alarm, alarm_limit, alarm_level)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.assetId,
      row.tenantId,
      row.configurationRevision,
      row.sampledAt ?? null,
      row.recordedAt ?? 1_700_000_000_000,
      row.value === undefined ? null : JSON.stringify(row.value),
      row.quality ?? 'GOOD',
      row.error ?? null,
      row.alarm ?? 'NORMAL',
      row.alarmLimit ?? null,
      row.alarmLevel ?? null,
    ],
  )
}

/** 一个位号资产（`kind='VARIABLE'`）。 */
export function variableAsset(
  code: string,
  id: string,
  content: Record<string, unknown> = { unit: 'mg/L' },
  revision = 1,
): ScadaAssetView {
  return {
    id,
    code,
    name: code,
    kind: 'VARIABLE',
    revision: String(revision),
    content,
  }
}
