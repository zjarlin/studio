/**
 * `/system/oauth2-token` 用例的**真 sql.js** 夹具。
 *
 * ## 只有描述符，不建模型
 *
 * 三份用例都走 `grm-db` 的**按描述符**端口（`db.pages()` / `db.deletesIn()`），
 * 一条都不需要模型。这不是图省事：`modelOfDescriptor()` 往 ts-grm 的**进程级**
 * `ALL_MODEL_MAP` 里写，而 `bun test tests` 把本包几个测试文件跑在同一个进程里 ——
 * 一旦这里建了 `OAuth2AccessToken` 模型，同进程里任何别的包再建同名模型都会拿到
 * `Duplicate models with same name`。
 *
 * ## DDL 逐字对齐迁移
 *
 * 列集合与类型来自 `backend-ts/generated/migrations.bundle.ts` 里那份
 * `CREATE TABLE "system_oauth2_access_token"`（SQLite 侧）：
 *
 * ```
 * id INTEGER NOT NULL, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
 * updater INTEGER, creator INTEGER, access_token TEXT NOT NULL,
 * client_id TEXT NOT NULL, expires_time TIMESTAMP NOT NULL,
 * refresh_token TEXT NOT NULL, tenant_id INTEGER, user_id INTEGER NOT NULL,
 * user_type INTEGER NOT NULL, scopes TEXT, user_info TEXT
 * ```
 *
 * 可空位逐列照抄：`update_time` / `updater` / `creator` / `tenant_id` /
 * `scopes` / `user_info` 可空，其余 `NOT NULL` —— 与 PG 侧
 * `information_schema` 的答案逐列相同（实测 `wt_imp_jvm`）。
 *
 * 时间列声明成 `TIMESTAMP`（SQLite 里是不做转换的亲和性），种子行写**文本**：
 * SQLite 不做类型校验，写进去的 `'2026-12-03 01:50:10'` 原样存原文，
 * 与 PG 侧 `timestamp without time zone` 的文本同形。这正是被测代码要处理的形状
 * （`expiresTime` 在描述符上是 `varchar`，读回来就是那段原文）。
 */
import { Context, type Fiber } from '@deepseek-ai/cordis'
import initSqlJs from 'sql.js'
import { OAuth2AccessToken, grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  registerDescriptors,
  type ModelDescriptor,
} from '@zjarlin/grm-db/backend'

/**
 * 形状像一次函数调用（`datetime('now')` / `strftime(…)`）就当作 **SQL 表达式**原样内联，
 * 否则当文本补引号。见 {@link insertToken} 里的四档表。
 *
 * 判据刻意收窄到「标识符 + 左括号」：放开来匹配任何含 `(` 的文本会在
 * 「令牌里刚好有个括号」时把它当表达式执行 —— 那是把夹具变成注入点。
 */
const SQL_EXPRESSION = /^(datetime|strftime|date|time|julianday|unixepoch)\s*\(/

const SCHEMA = `
CREATE TABLE system_oauth2_access_token (
  id INTEGER NOT NULL,
  create_time TIMESTAMP NOT NULL,
  update_time TIMESTAMP,
  updater INTEGER,
  creator INTEGER,
  access_token TEXT NOT NULL,
  client_id TEXT NOT NULL,
  expires_time TIMESTAMP NOT NULL,
  refresh_token TEXT NOT NULL,
  tenant_id INTEGER,
  user_id INTEGER NOT NULL,
  user_type INTEGER NOT NULL,
  scopes TEXT,
  user_info TEXT,
  PRIMARY KEY (id)
)
`

/**
 * 本表的描述符 —— 从**实体声明**投影，不在夹具里手写列名。
 *
 * 手写会与装配层注册的那一份漂移，而漂移的症状是「service 在夹具里对、在真应用里 500」。
 */
const TOKEN_DESCRIPTOR: ModelDescriptor = grmModelOf(OAuth2AccessToken)

/** 夹具打开的一条连接 + 它的回收函数。 */
export interface TokenDatabase {
  readonly db: Db
  dispose(): Promise<void>
}

/**
 * 打开一个**纯内存** sql.js 库并把它接进 ts-grm。
 *
 * 三个顺序点不能换（与 `system-post/tests/support/database.ts` 同源）：
 *
 * 1. `root.plugin(Db, …)` 时就要给 `naming`：列名例外挂在**命名策略**上，
 *    晚给会得到「驼峰属性被当列名」的 `no such column`；
 * 2. `ready()` 必须在任何 `client()` / `transaction()` 之前，否则报
 *    `grm-db: 过滤器尚未初始化，装配层必须先 await db.ready()`；
 * 3. `registerDescriptors()` 要在建表**之前**：`db.pages()` 的端口在**构造期**
 *    校验描述符（`requireDescriptor()`），表还没建就先抛「没有对应的描述符」
 *    会把「表不存在」这个真正的原因藏起来。
 */
export async function openTokenSqlite(): Promise<TokenDatabase> {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'sqljs',
    options: {
      sqlJsDatabase: raw,
      naming: namingOverridesOfDescriptors([TOKEN_DESCRIPTOR]),
    },
  })
  const db = root.grmDb
  await db.ready()
  registerDescriptors([TOKEN_DESCRIPTOR])
  await db.connection().query(SCHEMA)
  return {
    db,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

/** 一行令牌的种子形状（用例里只写关心的列，其余给默认）。 */
export interface TokenSeedRow {
  readonly id: number
  readonly accessToken: string
  /** `null` 表示库里是 NULL（读侧整个键不出现）。 */
  readonly tenantId?: number | null
  /** 相对「现在」的偏移（分钟）。正数 = 未过期，负数 = 已过期。 */
  readonly expiresInMinutes: number
  readonly updateTime?: string | null
  readonly scopes?: string | null
  readonly userInfo?: string | null
  readonly userId?: number
  readonly userType?: number
  readonly clientId?: string
  readonly refreshToken?: string
  readonly createTime?: string
}

/**
 * 直接写一行令牌，避免用被测接口准备夹具。
 *
 * 走 `db.connection().query()` 而不是写端口：这里要的是「把库填成迁移脚本的样子」，
 * 用写端口反而会引入被测代码作前置。
 *
 * `expires_time` 用 SQLite 的 `datetime('now', '±N minutes')` 现算，形状是
 * `YYYY-MM-DD HH:MM:SS`（UTC），与被测代码用 `databaseNowOf()` 取的文本同形 ——
 * 这一条是**关键**：夹具若用本地时间写，被测的 UTC 判据会整体错 8 小时，
 * 而那症状看起来像判据写反了。
 */
export async function insertToken(db: Db, row: TokenSeedRow): Promise<void> {
  const columns = [
    'id', 'create_time', 'update_time', 'access_token', 'client_id', 'expires_time',
    'refresh_token', 'tenant_id', 'user_id', 'user_type', 'scopes', 'user_info',
  ]
  const now = "datetime('now')"
  const offset = `datetime('now', '${row.expiresInMinutes >= 0 ? '+' : '-'}${Math.abs(row.expiresInMinutes)} minutes')`
  const values: unknown[] = [
    row.id,
    row.createTime ?? now,
    row.updateTime === undefined ? now : row.updateTime,
    row.accessToken,
    row.clientId ?? 'default',
    offset,
    row.refreshToken ?? 'rt',
    row.tenantId === undefined ? 2002 : row.tenantId,
    row.userId ?? 1,
    row.userType ?? 1,
    row.scopes === undefined ? '[]' : row.scopes,
    row.userInfo === undefined ? null : row.userInfo,
  ]
  /**
   * 三档值的写法各不相同，混用会让「文本还是表达式」变成靠运气的事：
   *
   * | 调用方给的 | 落进 SQL 的 |
   * | --- | --- |
   * | `123`（数字） | `123` |
   * | `null` | `NULL` |
   * | `"datetime('now')"`（**表达式**，见 {@link SQL_EXPRESSION}） | 原样 |
   * | `'2026-12-03 01:50:10'`（文本） | `'2026-12-03 01:50:10'`（**补引号**） |
   *
   * 第四行是必须的：`client_id` 的默认值 `'default'` 不加引号会变成 SQL 关键字，
   * 报 `near "default": syntax error` —— 而那是一个与判据无关的语法错误，
   * 它会掩盖掉 18 条用例里真正要验的东西。
   */
  const rendered = values.map((value) => {
    if (value === null || value === undefined) return 'NULL'
    if (typeof value === 'number') return String(value)
    const text = String(value)
    return SQL_EXPRESSION.test(text) ? text : `'${text.replaceAll("'", "''")}'`
  })
  await db.connection().query(
    `INSERT INTO system_oauth2_access_token (${columns.join(', ')}) VALUES (${rendered.join(', ')})`,
  )
}

/** 读回全部令牌的 `access_token`，升序 —— 断言「删掉了哪些」时用。 */
export async function accessTokensOf(db: Db): Promise<readonly string[]> {
  const result = await db.connection().query<{ access_token: unknown }>(
    'SELECT access_token FROM system_oauth2_access_token ORDER BY access_token',
  )
  return result.rows.map((row) => String(row.access_token))
}
