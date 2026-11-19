import type { DbConnection } from '@zjarlin/platform-db/backend'
import { sqljsDriver } from '@zjarlin/platform-db/drivers'

/**
 * 真 sql.js 连接上的三张表。
 *
 * 为什么不用「记录连接」：本包的 SQL 里已经有 `ILIKE` / `ESCAPE` /
 * `LIMIT ? OFFSET ?` / `COUNT(*)` 这类**方言相关**语句，记录式假库只会把 SQL 文本
 * 抄一遍再断言它等于自己 —— 真正的缺陷（列名写错、`?` 绑定顺序错位、`COUNT(*)`
 * 在空表上回 `undefined`）一个都拦不住。`docs/features/ts-backend-migration`
 * 的纪律也要求「测试跑真库，记录连接的用例只覆盖分支」。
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
  value TEXT NOT NULL
);
`

/** 纯内存 sql.js 连接；不挂 `location`，不会落盘。 */
export async function openSqlite(): Promise<DbConnection> {
  const db = await sqljsDriver.connect({
    host: '127.0.0.1',
    port: 5432,
    database: '',
    user: '',
    password: '',
    logging: false,
    connectTimeoutMillis: 10_000,
  })
  // 必须逐条执行：`db.query()` 走 TypeORM 的 `SqljsQueryRunner`，底层 sql.js 的
  // `prepare()` 只执行串里的第一条语句，其余静默丢弃（`platform-db` 的测试里已踩过）。
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.query(trimmed)
    }
  }
  return db
}

export interface DictDataInput {
  /**
   * 主键。**大数必须写成字符串**（`'2080523674778288135'`）。
   *
   * 写成 number 字面量会在**进入 SQL 之前**就被 JS 舍入：19 位雪花编号超过
   * 2^53，`2080523674778288135` 在源码里已经是 `2080523674778288000`，于是两条
   * 兄弟行会撞成同一个主键（第一次跑这份测试时就是这样炸的 `UNIQUE constraint
   * failed`）。SQLite 的 INTEGER 亲和性对**字符串**是精确的十进制解析，所以
   * 传字符串能存进精确的 int64，读侧再用 `CAST(id AS TEXT)` 拿回原文。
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
export async function insertDictData(db: DbConnection, input: DictDataInput): Promise<void> {
  await db.query(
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
export async function insertDictType(db: DbConnection, input: DictTypeInput): Promise<void> {
  await db.query(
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
}

/** 直接写一行系统参数。 */
export async function insertConfig(db: DbConnection, input: ConfigInput): Promise<void> {
  await db.query(
    `INSERT INTO infra_config
      (id, create_time, update_time, category, config_key, name, remark, type, visible, value)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    ],
  )
}
