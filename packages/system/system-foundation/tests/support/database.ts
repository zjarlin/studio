import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { DictData, DictType, LowcodeRuntimeContract, SystemConfig, grmModelOf } from '@zjarlin/entity-model/backend'
import {

  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  type DbDriver,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'
import {
  assertFixtureSchema,
  fixtureSchemaName,
  withFixtureSearchPath,
} from '@zjarlin/tgm-ext/fixture-schema'

/**
 * 两份用例共用的**真 sql.js** 夹具 —— 连的是 ts-grm。
 *
 * ## 为什么夹具本身也换了 ORM
 *
 * 迁移前这里是 `platform-db` 的 `sqljsDriver.connect()` + `db.setEntities(...)`
 * （TypeORM 元数据）。功能包已经不再 import TypeORM，夹具若还绑着它，会造成两种假象：
 *
 * 1. 「测试全绿」里有一半的语句走的是**另一条**连接上的另一套命名规则 ——
 *    `db.query('INSERT INTO system_dict_data …')` 成功不证明 `db.queries()` 找得到那张表；
 * 2. 删 `typeorm` 依赖时夹具先红，而这与「功能包迁完了吗」是两件事，混在一起
 *    会让人以为还有业务代码在用 TypeORM。
 *
 * 所以夹具照抄 `system-post/tests/support/database.ts`：真 `Context` +
 * `root.plugin(Db, …)` + `registerModels()` + `ready()`，断言的是**被测服务手里那条连接**。
 *
 * ## 三张表
 *
 * | 表 | 端点 | 守的是什么 |
 * | --- | --- | --- |
 * | `system_dict_data` | `/system/dict-data/**` | 逻辑删除过滤、19 位编号、`keyword` 搜三列 |
 * | `system_dict_type` | `/system/dict-type/**` | `id DESC` 排序、`enum_output_package` 只在选项里 |
 * | `infra_config` | `/infra/config/**` | `key → config_key` 的列名例外、布尔列的两种方言形状 |
 * | `lowcode_runtime_contract` | 写侧 | `create` / `upsert` 的必填校验（`MODEL:dictType` 等三份契约） |
 *
 * ## DDL 逐字对齐迁移
 *
 * 建表语句与 `V20260926_110003__system_foundation_baseline.sql` 的列集合逐字对齐
 * （同一份 DDL 被 SQLite 与 PostgreSQL 两边执行）。注意 `system_dict_type` 里
 * **有** `enum_output_package`、响应里却从不出现 —— 见 `rows.ts` 的说明。
 */
const SCHEMA = `
CREATE TABLE system_dict_data (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  updater INTEGER, creator INTEGER, deleted INTEGER NOT NULL DEFAULT 0,
  color_type TEXT, css_class TEXT, dict_type TEXT NOT NULL, label TEXT NOT NULL,
  remark TEXT, sort INTEGER, status INTEGER NOT NULL, value TEXT NOT NULL
);
CREATE TABLE system_dict_type (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  updater INTEGER, creator INTEGER, deleted INTEGER NOT NULL DEFAULT 0,
  enum_output_mode TEXT, enum_output_package TEXT, enum_target_module TEXT,
  name TEXT NOT NULL, owner_package TEXT, remark TEXT, status INTEGER NOT NULL,
  type TEXT NOT NULL
);
CREATE TABLE infra_config (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  updater INTEGER, creator INTEGER, category TEXT NOT NULL, config_key TEXT NOT NULL,
  name TEXT NOT NULL, remark TEXT, type INTEGER NOT NULL, visible INTEGER NOT NULL,
  value TEXT NOT NULL, deletable INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE lowcode_runtime_contract (
  contract_key TEXT PRIMARY KEY, target_module TEXT NOT NULL,
  route_config TEXT NOT NULL, contract_config TEXT
);
`

/**
 * 夹具的三份描述符 —— 全部从**实体声明**投影，不在夹具里手写列名。
 *
 * 手写会与装配层注册的那一份漂移，而漂移的症状是「service 在夹具里对、在真应用里 500」。
 * 生产路径上这三张表由 `registerGrmModels()` 用同一份 `SYSTEM_ENTITIES` 注册。
 */
const DESCRIPTORS: readonly ModelDescriptor[] = [
  grmModelOf(DictData),
  grmModelOf(DictType),
  grmModelOf(SystemConfig),
  // 写侧的契约表：`LowcodeContractResolver` 走 `db.queries()` 读 `MODEL:*`，
  // 少了它，`create` 在**校验之前**就炸（错误文案会说是 registerGrmModels 漏了表）。
  grmModelOf(LowcodeRuntimeContract),
]

/** 夹具打开的一条连接 + 它的回收函数。 */
export interface FoundationDatabase {
  readonly db: Db
  dispose(): Promise<void>
}

/**
 * 打开一个**纯内存** sql.js 库并把它接进 ts-grm。
 *
 * 五个顺序点都不能换（与 `system-post` / `system-tenant` 的夹具同一份理由）：
 *
 * 1. `root.plugin(Db, …)` 时就要给 `naming`：列名例外（`SystemConfig.key → config_key`）
 *    挂在**命名策略**上，`prop` 没有列名入口，晚给会得到「驼峰属性被当列名」的
 *    `no such column: config_key`；
 * 2. `registerModels()` 必须在 `ready()` **之前**：`ready()` 会
 *    `createGlobalFilterManager(entities())` 建一次过滤器快照；
 * 3. `ready()` 必须在任何 `client()` / `transaction()` 之前，否则报
 *    `tgm-ext: 过滤器尚未初始化，装配层必须先 await db.ready()`；
 * 4. 建表语句**逐条**执行：sql.js 的 `prepare()` 只执行串里的第一条，其余静默丢弃；
 * 5. `registerModels()` 之后才 `ready()`，且三者都在「第一次 `db.queries()`」之前
 *    —— 端口在构造时就对描述符校验投影属性名（`tgm-ext/backend/query.ts`）。
 */
export async function openFoundationSqlite(): Promise<FoundationDatabase> {
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: {
      sqlJsDatabase: raw.native,
      naming: namingOverridesOfDescriptors(DESCRIPTORS),
    },
  })
  const db = root.grmDb
  db.registerModels('system-foundation-tests', DESCRIPTORS.map(modelOfDescriptor))
  await db.ready()
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.connection().query(trimmed)
    }
  }
  return {
    db,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

/**
 * 直接发一条参数化 SQL（夹具准备与断言用）。
 *
 * 为什么不让夹具也走写端口：这里要的是「把库填成迁移脚本的样子」与「读回落库原文」，
 * 用被测代码（`saveModel` / `queries`）作前置会让它们一坏所有用例一起红，
 * 而红的地方看起来是用例自己的夹具。
 *
 * `?` 占位符按**连接的风格**翻成 `$n`：夹具的 `insert*` 只写一份双方言 SQL，
 * 而 `DbConnection.query()` 是驱动原语 —— `pg` 只认 `$n`，sql.js 只认 `?`。
 * 这一段与 `system-tenant` 夹具的 `toDialectPlaceholders()` 同一件事，区别是这里
 * 直接读连接上的 `placeholder`，不另抄一份方言判断。
 */
export async function query<Row extends object = Record<string, unknown>>(
  db: Db,
  sql: string,
  params?: readonly unknown[],
): Promise<{ rows: Row[]; rowCount: number }> {
  const connection = db.connection()
  const text = connection.placeholder === 'numbered' ? numberedPlaceholders(sql) : sql
  return await connection.query<Row>(text, params)
}

/**
 * 把一条 SQL 里的 `?` 逐个换成 `$1`、`$2`……
 *
 * 只看**代码位**，跳过单引号串：夹具的 DDL 与 INSERT 里都有 `'` 括起来的字面量
 * （`'2026-01-01 00:00:00'` 这类没有 `?`，但把判定写成「整串盲替换」就等于埋一颗
 * 「以后某个字面量带了问号就错位」的雷）。SQL 的单引号转义是 `''`，这里照它处理。
 */
function numberedPlaceholders(sql: string): string {
  let next = 0
  let inString = false
  let out = ''
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index]
    if (char === "'") {
      // `''` 是转义的单引号，两个字符一起跳过（否则闭合状态会翻错）。
      if (inString && sql[index + 1] === "'") {
        out += "''"
        index += 1
        continue
      }
      inString = !inString
      out += char
      continue
    }
    if (char === '?' && !inString) {
      next += 1
      out += `$${next}`
      continue
    }
    out += char
  }
  return out
}

export interface DictDataInput {
  /**
   * 主键。**大数必须写成字符串**（`'2080523674778288135'`）。
   *
   * 写成 number 字面量会在**进入 SQL 之前**就被 JS 舍入：19 位雪花编号超过
   * 2^53，`2080523674778288135` 在源码里已经是 `2080523674778288000`，于是两条
   * 兄弟行会撞成同一个主键（第一次跑这份测试时就是这样炸的 `UNIQUE constraint
   * failed`）。SQLite 的 INTEGER 亲和性对**字符串**是精确的十进制解析，所以
   * 传字符串能存进精确的 int64，读侧再由端口的 `cast(id as text)` 拿回原文。
   */
  readonly id: number | string
  readonly dictType: string
  readonly label: string
  readonly value: string
  readonly sort?: number | null
  readonly status?: number
  readonly colorType?: string | null
  readonly cssClass?: string | null
  readonly remark?: string | null
  readonly createTime?: string
  readonly updateTime?: string | null
  readonly updater?: number | null
  readonly creator?: number | null
  readonly deleted?: number
}

/** 直接写一行字典数据，避免用被测接口准备夹具。 */
export async function insertDictData(db: Db, input: DictDataInput): Promise<void> {
  await query(
    db,
    `INSERT INTO system_dict_data
      (id, create_time, update_time, updater, creator, deleted, color_type, css_class,
       dict_type, label, remark, sort, status, value)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(input.id),
      input.createTime ?? '2026-01-01 00:00:00',
      input.updateTime === undefined ? '2026-01-02 03:04:05' : input.updateTime,
      input.updater ?? null,
      input.creator ?? null,
      input.deleted ?? 0,
      input.colorType ?? null,
      input.cssClass ?? null,
      input.dictType,
      input.label,
      input.remark ?? null,
      input.sort ?? null,
      input.status ?? 1,
      input.value,
    ],
  )
}

export interface DictTypeInput {
  /** 主键；理由同 `DictDataInput.id` —— 大数写成字符串。 */
  readonly id: number | string
  readonly type: string
  readonly name: string
  readonly status?: number
  readonly remark?: string | null
  readonly ownerPackage?: string | null
  readonly enumOutputMode?: string | null
  readonly enumOutputPackage?: string | null
  readonly enumTargetModule?: string | null
  readonly updater?: number | null
  readonly creator?: number | null
  readonly deleted?: number
}

/** 直接写一行字典类型。 */
export async function insertDictType(db: Db, input: DictTypeInput): Promise<void> {
  await query(
    db,
    `INSERT INTO system_dict_type
      (id, create_time, update_time, updater, creator, deleted, enum_output_mode,
       enum_output_package, enum_target_module, name, owner_package, remark, status, type)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(input.id),
      '2026-01-01 00:00:00',
      '2026-01-02 03:04:05',
      input.updater ?? null,
      input.creator ?? null,
      input.deleted ?? 0,
      input.enumOutputMode ?? null,
      input.enumOutputPackage ?? null,
      input.enumTargetModule ?? null,
      input.name,
      input.ownerPackage ?? null,
      input.remark ?? null,
      input.status ?? 1,
      input.type,
    ],
  )
}

export interface ConfigInput {
  /** 主键；理由同 `DictDataInput.id` —— 大数写成字符串。 */
  readonly id: number | string
  readonly category: string
  readonly key: string
  readonly name: string
  readonly value: string
  readonly type?: number
  readonly visible?: boolean
  readonly remark?: string | null
  readonly deletable?: boolean
}

/** 直接写一行系统参数。 */
export async function insertConfig(db: Db, input: ConfigInput): Promise<void> {
  await query(
    db,
    `INSERT INTO infra_config
      (id, create_time, update_time, category, config_key, name, remark, type, visible, value, deletable)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      String(input.id),
      '2026-01-01 00:00:00',
      '2026-01-02 03:04:05',
      input.category,
      input.key,
      input.name,
      input.remark ?? null,
      input.type ?? 2,
      input.visible === false ? 0 : 1,
      input.value,
      input.deletable === false ? 0 : 1,
    ],
  )
}

/**
 * PostgreSQL 夹具（`TS_PG_URL` 门控）。
 *
 * 建表语句与 sql.js 那份**同列集合**，只是类型换成 PG 的类型：
 *
 * - `id BIGINT`：协议里是 19 位雪花编号，`INTEGER` 装不下；
 * - `visible BOOLEAN`：sql.js 那份写 `INTEGER`（sql.js 不做类型校验），
 *   PG 上必须是真 `boolean`，否则「`visible = true` 传布尔参数」会报
 *   `column is boolean but expression is integer`；
 * - `create_time TIMESTAMP`：`pg` 会把它解析成 `Date`，而 `rows.ts` 的
 *   `dateTimeText()` 对 `Date` 与字符串都接得住 —— 这条路径因此两侧都覆盖到。
 *
 * 每个用例前都 `DROP TABLE`：PG 是**持久**的，不清表会让重复跑测试的行数翻倍。
 * 反过来说 sql.js 那份不需要（每次都是新的内存库）。
 *
 * ## 它跑在自己的 schema 里，因为清单里有**生产表名**
 *
 * `system_dict_data` / `system_dict_type` / `infra_config` 在真库里都是生产表。
 * 这份夹具曾经与它们同 schema（`public`），于是「把 `TS_PG_URL` 指到真库跑测试」
 * 就等于删生产表 —— 2026-12-03 `system-runtime-crud` 已经这么删过两次
 * （`wt_imp_jvm.runtime_resource` 的 12 条 iot 登记）。
 *
 * 隔离的做法与那两条判据写在 `@zjarlin/tgm-ext/fixture-schema`：**只写一份**，
 * 因为四个包各抄一遍等于给「四条各自漂移的机会」。
 *
 * `postgresDriver` 由**调用方**注入（`openFoundationPostgres` 的参数），不在这里
 * 静态 import：`tgm-ext` 的根入口不含 `pg`（那会让浏览器产物整片失败），本夹具也
 * 照装配层的同一方式显式注册驱动。
 */
/** 每次 `openFoundationPostgres()` 各用一个 schema 名（`pid` 之外再串一个序号）。 */
let fixtureSequence = 0

export async function openFoundationPostgres(
  url: string,
  driver: DbDriver,
): Promise<FoundationDatabase> {
  const schema = fixtureSchemaName(++fixtureSequence)
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: {
      // `search_path` 只能由连接串带进去：池里的会话按需签出，`SET` 只改当前那一条。
      url: withFixtureSearchPath(url, schema),
      naming: namingOverridesOfDescriptors(DESCRIPTORS),
    },
  })
  const db = root.grmDb
  db.useDriver(driver)
  db.registerModels('system-foundation-tests', DESCRIPTORS.map(modelOfDescriptor))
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

/** PG 的建表语句；逐条给（`pg` 的多语句 `query()` 报 `42601`，见 `system-tenant` 的账）。 */
const POSTGRES_SCHEMA: readonly string[] = [
  'DROP TABLE IF EXISTS system_dict_data',
  'DROP TABLE IF EXISTS system_dict_type',
  'DROP TABLE IF EXISTS infra_config',
  `CREATE TABLE system_dict_data (
    id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater BIGINT, creator BIGINT, deleted INTEGER NOT NULL DEFAULT 0,
    color_type VARCHAR(255), css_class VARCHAR(255), dict_type VARCHAR(255) NOT NULL,
    label VARCHAR(255) NOT NULL, remark VARCHAR(255), sort INTEGER,
    status INTEGER NOT NULL, value VARCHAR(255) NOT NULL
  )`,
  `CREATE TABLE system_dict_type (
    id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater BIGINT, creator BIGINT, deleted INTEGER NOT NULL DEFAULT 0,
    enum_output_mode VARCHAR(255), enum_output_package VARCHAR(255),
    enum_target_module VARCHAR(255), name VARCHAR(255) NOT NULL,
    owner_package VARCHAR(255), remark VARCHAR(255), status INTEGER NOT NULL,
    type VARCHAR(255) NOT NULL
  )`,
  `CREATE TABLE infra_config (
    id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    updater BIGINT, creator BIGINT, category VARCHAR(255) NOT NULL,
    config_key VARCHAR(255) NOT NULL, name VARCHAR(255) NOT NULL, remark VARCHAR(255),
    type INTEGER NOT NULL, visible BOOLEAN NOT NULL, value VARCHAR(255) NOT NULL,
    deletable BOOLEAN NOT NULL DEFAULT TRUE
  )`,
  'DROP TABLE IF EXISTS lowcode_runtime_contract',
  `CREATE TABLE lowcode_runtime_contract (
    contract_key VARCHAR(255) PRIMARY KEY, target_module VARCHAR(255) NOT NULL,
    route_config TEXT NOT NULL, contract_config TEXT
  )`,
]

/**
 * 契约迁移文件（三份 `MODEL:*` 与 `post` 都在这一份里）。
 *
 * 路径与 `system-post` 的夹具同源：`lib/system/foundation` 的 Flyway 目录。
 */
const LOWCODE_CONTRACT_MIGRATION = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../migrations/postgres/system/foundation'
    + '/R__lowcode_runtime_contract_lib_biz_system_foundation.sql',
)

/** 从迁移 SQL 里取出某个 `contract_key` 的 `route_config` 原文（dollar-quoted）。 */
export function lowcodeContractJsonOf(contractKey: string): string {
  const sql = readFileSync(LOWCODE_CONTRACT_MIGRATION, 'utf8')
  const marker = `('${contractKey}',`
  const tupleStart = sql.indexOf(marker)
  if (tupleStart < 0) {
    throw new Error(`迁移里找不到契约 ${contractKey}`)
  }
  const open = sql.indexOf('$lowcode$', tupleStart)
  if (open < 0) {
    throw new Error(`契约 ${contractKey} 的 route_config 不是 dollar-quoted 串`)
  }
  const close = sql.indexOf('$lowcode$', open + '$lowcode$'.length)
  if (close < 0) {
    throw new Error(`契约 ${contractKey} 的 route_config 没有闭合`)
  }
  return sql.slice(open + '$lowcode$'.length, close)
}

/**
 * 写入一行真契约（`target_module` 取迁移里的 `:lib:system:foundation`）。
 *
 * 契约**不手写**：`required` / `createWritable` 抄错一位的后果是「用例全绿、真库
 * 400」—— 而这份文件的 `g1.py`…`g6.py` 探针正是按迁移里的契约打出来的。
 */
export async function insertContract(db: Db, contractKey: string): Promise<void> {
  await query(
    db,
    `INSERT INTO lowcode_runtime_contract (contract_key, target_module, route_config, contract_config)
     VALUES (?, ?, ?, NULL)`,
    [contractKey, ':lib:system:foundation', lowcodeContractJsonOf(contractKey)],
  )
}
