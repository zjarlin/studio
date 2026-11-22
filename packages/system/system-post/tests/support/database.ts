import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import { sqljsDriver } from '@zjarlin/platform-db/drivers'
import { SYSTEM_ENTITIES } from '@zjarlin/entity-model/backend'

/**
 * `/system/post` 两份用例共用的**真 sql.js** 夹具。
 *
 * 四张表：`system_post`、`system_dict_data`（`status_dictText` 必须真查字典才翻得出来）、
 * `system_user_post`（删除要连带清中间表）、`lowcode_runtime_contract`（写侧的契约校验）。
 *
 * DDL 逐字对齐迁移：
 * - `system_post` ← `V20260926_110003__system_foundation_baseline.sql`（SQLite 侧），
 *   列集合与 `V1000.938570725__model_jimmer_generated.sql`（PG 侧）同形；
 * - `system_dict_data` / `system_user_post` ← `system-user` 的两份基线；
 * - `lowcode_runtime_contract` ← `V20260926_100000__lowcode_runtime_contract.sql`。
 *
 * 种子行**逐字照抄** `V20260702_170500__system_post_initial_data.sql` 的四行
 * （`id = 2 / 4 / 5 / 7`）。照抄而不是自造，是为了让断言里的数字（
 * `page` 回 `7,5,4,2`、六个别名回 `2,4,5,7`、`?code=e` 回两行）与 182 上的
 * JVM 探针同一个口径 —— 自造夹具等于换了一套期望值，「测试全绿但线上分叉」的经典来源。
 */
const SCHEMA = `
CREATE TABLE system_post (
  id INTEGER NOT NULL,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  code TEXT NOT NULL,
  name TEXT,
  remark TEXT,
  sort INTEGER,
  status INTEGER NOT NULL,
  PRIMARY KEY (id)
);
CREATE TABLE system_dict_data (
  id INTEGER PRIMARY KEY, dict_type TEXT NOT NULL, label TEXT NOT NULL,
  value TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE system_user_post (
  user_id INTEGER NOT NULL,
  post_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE TABLE lowcode_runtime_contract (
  contract_key TEXT PRIMARY KEY,
  target_module TEXT NOT NULL,
  route_config TEXT NOT NULL,
  contract_config TEXT
);
`

/** 纯内存 sql.js 连接；不挂 `location`，不会落盘。 */
export async function openPostSqlite(): Promise<DbConnection> {
  const db = await sqljsDriver.connect({
    host: '127.0.0.1',
    port: 5432,
    database: '',
    user: '',
    password: '',
    logging: false,
    connectTimeoutMillis: 10_000,
  })
  // 必须逐条执行：`db.query()` 走 `SqljsQueryRunner`，底层 sql.js 的 `prepare()`
  // 只执行串里的第一条语句，其余静默丢弃。
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.query(trimmed)
    }
  }
  // **实体元数据必须先于任何读注册**：读写两侧都走 `db.manager()` + `Repository`，
  // 没注册时报 `No metadata for "Post"`。生产宿主在 `createApp()` 里做同一件事。
  await db.setEntities([...SYSTEM_ENTITIES])
  return db
}

/** 生产种子的一行岗位。 */
export interface PostSeedRow {
  readonly id: number
  readonly code: string
  readonly name: string | null
  readonly sort: number | null
  /** `null` 是库里的 NULL（读侧整个键不出现）；空串是「键在、值空」。 */
  readonly remark: string | null
  readonly status: number
  readonly createTime: string
  readonly updateTime: string | null
  readonly creator?: number | null
  readonly updater?: number | null
}

/** `V20260702_170500__system_post_initial_data.sql` 的 4 行，逐字照抄。 */
export const POST_SEED: readonly PostSeedRow[] = [
  {
    id: 2, code: 'se', name: '项目经理', sort: 2, remark: '', status: 0,
    createTime: '2021-01-05 17:03:48', updateTime: '2023-11-15 09:18:20',
  },
  {
    id: 4, code: 'user', name: '普通员工', sort: 4, remark: '111222', status: 0,
    createTime: '2021-01-05 17:03:48', updateTime: '2025-03-24 21:32:40',
  },
  {
    id: 5, code: 'HR', name: '人力资源', sort: 5, remark: '`', status: 0,
    createTime: '2024-03-24 20:45:40', updateTime: '2025-03-29 19:08:10',
  },
  {
    id: 7, code: 'test', name: '测试', sort: 10, remark: null, status: 0,
    createTime: '2025-09-02 08:45:57', updateTime: '2025-09-02 08:45:57',
  },
]

/** 直接写一行岗位，避免用被测接口准备夹具。 */
export async function insertPost(db: DbConnection, row: PostSeedRow): Promise<void> {
  await db.query(
    `INSERT INTO system_post
      (id, create_time, update_time, updater, creator, code, name, sort, remark, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.createTime,
      row.updateTime,
      row.updater ?? 1,
      row.creator ?? 1,
      row.code,
      row.name,
      row.sort,
      row.remark,
      row.status,
    ],
  )
}

/** `common_status` 的两行（`0=关闭 / 1=开启`），编号照抄迁移脚本。 */
export async function insertCommonStatus(db: DbConnection): Promise<void> {
  await db.query(
    'INSERT INTO system_dict_data (id, dict_type, label, value, deleted) VALUES (?, ?, ?, ?, 0)',
    [8100000000000, 'common_status', '关闭', '0'],
  )
  await db.query(
    'INSERT INTO system_dict_data (id, dict_type, label, value, deleted) VALUES (?, ?, ?, ?, 0)',
    [8100000000001, 'common_status', '开启', '1'],
  )
}

/** 四行岗位 + 两行字典；不建中间表数据（要测级联的用例自己调 {@link insertUserPost}）。 */
export async function seedPostDatabase(db: DbConnection): Promise<void> {
  for (const row of POST_SEED) {
    await insertPost(db, row)
  }
  await insertCommonStatus(db)
}

/** `system_user_post` 的一行（岗位被删时要连带消失）。 */
export async function insertUserPost(
  db: DbConnection,
  userId: number,
  postId: number,
): Promise<void> {
  await db.query('INSERT INTO system_user_post (user_id, post_id) VALUES (?, ?)', [userId, postId])
}

/** 中间表里挂着某个岗位的用户编号，升序。 */
export async function userPostUsersOf(db: DbConnection, postId: number): Promise<readonly number[]> {
  const result = await db.query<{ user_id: unknown }>(
    'SELECT user_id FROM system_user_post WHERE post_id = ? ORDER BY user_id',
    [postId],
  )
  return result.rows.map((row) => Number(row.user_id))
}

/** `system_post` 的一行（断言「落库到底是什么」用，不经过被测代码）。 */
export async function postRow(
  db: DbConnection,
  id: string | number,
): Promise<Record<string, unknown> | null> {
  const result = await db.query<Record<string, unknown>>(
    `SELECT id, create_time, update_time, updater, creator, code, name, sort, remark, status
     FROM system_post WHERE id = ?`,
    [id],
  )
  return result.rows[0] ?? null
}

/**
 * `MODEL:post` 的**真契约快照**。
 *
 * 与 `system-user/tests/support/lowcode.ts` 同一条理由：从 Flyway 迁移里读出原 JSON，
 * 而不是在测试里手写属性表。`required` / `createWritable` 抄错一位的后果是
 * 「测试全绿、真库 400」，而读真迁移的另一个好处是契约一变测试就跟着变。
 *
 * `MODEL:post` 住在 **foundation** 的 repeatable migration 里（岗位实体属于
 * `lib/system/foundation`，不是 `lib/system/user`）。
 */
const POST_CONTRACT_MIGRATION = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../lib/system/foundation/src/main/resources/db/migration'
    + '/R__lowcode_runtime_contract_lib_biz_system_foundation.sql',
)

/** 从迁移 SQL 里取出某个 `contract_key` 的 `route_config` 原文。 */
export function lowcodeContractJsonOf(contractKey: string): string {
  const sql = readFileSync(POST_CONTRACT_MIGRATION, 'utf8')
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

/** 写入一行契约（`target_module` 取真迁移里的 `:lib:system:foundation`）。 */
export async function insertPostContract(db: DbConnection, contractKey = 'MODEL:post'): Promise<void> {
  await db.query(
    `INSERT INTO lowcode_runtime_contract (contract_key, target_module, route_config, contract_config)
     VALUES (?, ?, ?, NULL)`,
    [contractKey, ':lib:system:foundation', lowcodeContractJsonOf(contractKey)],
  )
}
