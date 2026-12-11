import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { DictData, LowcodeRuntimeContract, Post, SystemUserPost, grmModelOf } from '@zjarlin/entity-model/backend'
import {

  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  registerDescriptors,
  type DbSession,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'

/**
 * `/system/post` 三份用例共用的**真 sql.js** 夹具 —— 连的是 ts-grm。
 *
 * ## 为什么夹具本身也换了 ORM
 *
 * 迁移前这里是 `platform-db` 的 `sqljsDriver.connect()` + `db.setEntities(...)`
 * （TypeORM 元数据）。功能包已经不再 import TypeORM，夹具若还绑着它，会造成两种假象：
 *
 * 1. 「测试全绿」里有一半的语句走的是**另一条**连接上的另一套命名规则 ——
 *    `db.query('INSERT INTO system_post …')` 成功不证明 `saveModel` 找得到那张表；
 * 2. 删 `typeorm` 依赖时夹具先红，而这与「功能包迁完了吗」是两件事，混在一起
 *    会让人以为还有业务代码在用 TypeORM。
 *
 * 所以夹具照抄 `system-area/tests/service.test.ts` 的 `openDb()`：真 `Context` +
 * `root.plugin(Db, …)` + `registerModels()` + `ready()`，断言的是**被测服务手里那条连接**。
 *
 * ## 四张表，为什么是这四张
 *
 * | 表 | 谁来写 | 守的是什么 |
 * | --- | --- | --- |
 * | `system_post` | 读写两侧 | 主表本身 |
 * | `system_dict_data` | 读侧 + 写侧 | `status_dictText` 必须真查字典才翻得出来 |
 * | `system_user_post` | 写侧 | 删除要连带清中间表（**复合主键**，建不出模型） |
 * | `lowcode_runtime_contract` | 写侧 | CREATE 阶段的必填校验 |
 *
 * ## DDL 逐字对齐迁移
 *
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
  value TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
  sort INTEGER, status INTEGER NOT NULL DEFAULT 1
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

/**
 * 夹具的四个描述符 —— 全部从**实体声明**投影，不在夹具里手写列名。
 *
 * 手写会与装配层注册的那一份漂移，而漂移的症状是「service 在夹具里对、在真应用里 500」。
 * 生产路径上这四张表由 `registerGrmModels()` 用同一份 `SYSTEM_ENTITIES` 注册。
 */
const POST_DESCRIPTOR: ModelDescriptor = grmModelOf(Post)
const DICT_DATA_DESCRIPTOR: ModelDescriptor = grmModelOf(DictData)
const CONTRACT_DESCRIPTOR: ModelDescriptor = grmModelOf(LowcodeRuntimeContract)
/**
 * `system_user_post` 是**复合主键**（`user_id + post_id`）—— ts-grm 的 `model()`
 * 只收一个 `idKey`，所以它建不出模型（`modelOfDescriptor()` 会显式抛错）。
 *
 * 这里**不建模型**，只 `registerDescriptors()`：写侧的级联删除走
 * `db.deletesIn(session, 'SystemUserPost')`，那条端口只读描述符。装配层
 * `splitModelsOfDescriptors()` 对这张表的处置逐字相同（跳过 + 登记描述符），
 * 所以夹具与生产同形。
 */
const USER_POST_DESCRIPTOR: ModelDescriptor = grmModelOf(SystemUserPost)

/** 夹具打开的一条连接 + 它的回收函数。 */
export interface PostDatabase {
  readonly db: Db
  /** 事务会话（用例里断言「同一个会话能看到未提交的写」时用）。 */
  dispose(): Promise<void>
}

/**
 * 打开一个**纯内存** sql.js 库并把它接进 ts-grm。
 *
 * 五个顺序点都不能换：
 *
 * 1. `root.plugin(Db, …)` 时就要给 `naming`：列名例外（若有）挂在**命名策略**上，
 *    `prop` 没有列名入口，晚给会得到「驼峰属性被当列名」的 `no such column`；
 * 2. `registerModels()` 必须在 `ready()` **之前**：`ready()` 会
 *    `createGlobalFilterManager(entities())` 建一次过滤器快照；
 * 3. `ready()` 必须在任何 `client()` / `transaction()` 之前，否则报
 *    `tgm-ext: 过滤器尚未初始化，装配层必须先 await db.ready()`；
 * 4. `registerDescriptors()` 给复合主键表补描述符（见 {@link USER_POST_DESCRIPTOR}）；
 * 5. 建表语句**逐条**执行：sql.js 的 `prepare()` 只执行串里的第一条，其余静默丢弃。
 */
export async function openPostSqlite(): Promise<PostDatabase> {
  const raw = createMemoryDatabase()
  const root = new Context()
  const descriptions = [POST_DESCRIPTOR, DICT_DATA_DESCRIPTOR, CONTRACT_DESCRIPTOR, USER_POST_DESCRIPTOR]
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: {
      sqlJsDatabase: raw.native,
      naming: namingOverridesOfDescriptors(descriptions),
    },
  })
  const db = root.grmDb
  db.registerModels('system-post-tests', [POST_DESCRIPTOR, DICT_DATA_DESCRIPTOR, CONTRACT_DESCRIPTOR].map(modelOfDescriptor))
  await db.ready()
  registerDescriptors([USER_POST_DESCRIPTOR])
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

/**
 * 直接写一行岗位，避免用被测接口准备夹具。
 *
 * 走 `db.connection().query()` 而不是写端口：这里要的是「把库填成迁移脚本的样子」，
 * 用写端口反而会引入被测代码（`saveModel`）作前置 —— 它一坏，所有用例一起红，
 * 而红的地方看起来是用例自己的夹具。
 */
export async function insertPost(db: Db, row: PostSeedRow): Promise<void> {
  await db.connection().query(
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
export async function insertCommonStatus(db: Db): Promise<void> {
  // `sort` 也照抄迁移（`关闭` 在 `开启` 前），因为 Excel 字典快照按 `sort asc` 排，
  // 而模板里的下拉选项顺序要与此一致。
  await db.connection().query(
    'INSERT INTO system_dict_data (id, dict_type, label, value, deleted, sort, status) VALUES (?, ?, ?, ?, 0, ?, 1)',
    [8100000000000, 'common_status', '关闭', '0', 1],
  )
  await db.connection().query(
    'INSERT INTO system_dict_data (id, dict_type, label, value, deleted, sort, status) VALUES (?, ?, ?, ?, 0, ?, 1)',
    [8100000000001, 'common_status', '开启', '1', 2],
  )
}

/** 四行岗位 + 两行字典；不建中间表数据（要测级联的用例自己调 {@link insertUserPost}）。 */
export async function seedPostDatabase(db: Db): Promise<void> {
  for (const row of POST_SEED) {
    await insertPost(db, row)
  }
  await insertCommonStatus(db)
}

/** `system_user_post` 的一行（岗位被删时要连带消失）。 */
export async function insertUserPost(db: Db, userId: number, postId: number): Promise<void> {
  await db.connection().query('INSERT INTO system_user_post (user_id, post_id) VALUES (?, ?)', [userId, postId])
}

/** 中间表里挂着某个岗位的用户编号，升序。 */
export async function userPostUsersOf(db: Db, postId: number): Promise<readonly number[]> {
  const result = await db.connection().query<{ user_id: unknown }>(
    'SELECT user_id FROM system_user_post WHERE post_id = ? ORDER BY user_id',
    [postId],
  )
  return result.rows.map((row) => Number(row.user_id))
}

/**
 * `system_post` 的一行（断言「落库到底是什么」用，不经过被测代码）。
 *
 * `id` 走 `CAST(id AS TEXT)`：sql.js 的 `integer` 主键按 double 解析，
 * 19 位编号在**交给 JS 之前**就舍入（与 `tgm-ext/backend/text.ts` 同一条理由）。
 * 这里的种子是 1 位编号，cast 不改变结果 —— 但它让「用例读回的形状」与
 * 生产读端口一致，而不是「用例读得准、端点读不准」。
 */
export async function postRow(
  db: Db,
  id: string | number,
): Promise<Record<string, unknown> | null> {
  const result = await db.connection().query<Record<string, unknown>>(
    // 参数**必须是字符串**：`better-sqlite3` 把数字参数按整数绑定，`CAST(? AS TEXT)`
    // 得到 '7' 但 `CAST(id AS TEXT)` 也是 '7' —— 看似能对；而 sql.js 把数字参数
    // 当文本，两边结果不同。生产代码（`save/one.ts` 的 `castOf`）也是拿字符串比，
    // 夹具必须与它同形，否则测的是一条生产上不会走的路径。
    `SELECT CAST(id AS TEXT) AS id, create_time, update_time, updater, creator,
            code, name, sort, remark, status
     FROM system_post WHERE CAST(id AS TEXT) = CAST(? AS TEXT)`,
    [String(id)],
  )
  return result.rows[0] ?? null
}

/** 事务内读一行（验「同一会话看得到未提交的写」时用）。 */
export async function postRowIn(session: DbSession, id: string | number): Promise<Record<string, unknown> | null> {
  const result = await session.query<Record<string, unknown>>(
    `SELECT CAST(id AS TEXT) AS id, code, status FROM system_post WHERE CAST(id AS TEXT) = CAST(? AS TEXT)`,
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
  '../../../../../migrations/postgres/system/foundation'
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
export async function insertPostContract(db: Db, contractKey = 'MODEL:post'): Promise<void> {
  await db.connection().query(
    `INSERT INTO lowcode_runtime_contract (contract_key, target_module, route_config, contract_config)
     VALUES (?, ?, ?, NULL)`,
    [contractKey, ':lib:system:foundation', lowcodeContractJsonOf(contractKey)],
  )
}
