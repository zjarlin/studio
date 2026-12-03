/**
 * 把一条（已分析的）SQL 跑成结果集：**限行、超时可报、读与写分开记账**。
 *
 * ## 四种语句，四种处置
 *
 * | 类别 | 事务 | 依据 |
 * | --- | --- | --- |
 * | `read` / `meta` | `begin` → 跑 → **无条件 `rollback`** | 读不该有任何副作用。回滚是**结构性**保证：不依赖「我们想到了所有写语句」 |
 * | `write` / `ddl` | `begin` → 跑 → **`commit`** | 用户要写就得真写。边界是**权限点**，不是事务 |
 * | `read-into` | 按 `ddl` 处置 | PostgreSQL 的 `select … into` 会建表 —— 它是 DDL，不是读 |
 * | `session` | **不执行** | 事务 / 挂库 / 赋值形式的 `pragma` 的回滚**收不回来**（实测），而连接是全局共用的；这类语句不按权限放行 |
 *
 * ## 为什么读用「回滚」而不是「只读事务」
 *
 * PostgreSQL 有 `SET TRANSACTION READ ONLY`，SQLite **没有可用的等价物**：
 * 直觉方案 `pragma query_only = 1` 实测**会话级粘住**（`commit` 与 `rollback` 之后都
 * 还是 1），而本工作台与整个应用共用同一份 sql.js 内存库 —— 一旦粘住，登录、登记、
 * 任何写都会报 `attempt to write a readonly database`，直到重启进程。所以那条路整段
 * 删掉，统一口径是**回滚**：SQLite 的 DDL 与 DML 在事务里都可回滚（实测
 * `create table` / `drop table` / `alter table` 全部回滚干净）。
 *
 * `SET TRANSACTION READ ONLY` 仍然在写的事务里**不装**：装了就写不进去。
 *
 * ## 超时：两种方言两种机制
 *
 * - PostgreSQL：`SET LOCAL statement_timeout`，服务端取消（实测 `57014`）。
 * - SQLite：驱动是**同步**的（`statement.step()` 阻塞事件循环），没有服务端可取消。
 *   于是墙钟只能决定「我们报告什么」，不能中断那条语句；回滚也仍在它返回之后才发生。
 *   已知副作用：超时之后驱动可能已经不在事务里，回滚会报
 *   `cannot rollback - no transaction is active` —— 那条必须被吞掉，否则「超时」
 *   会被报成「回滚失败」。
 *
 * ## 为什么写入要 `commit`，而不是「装模作样成功再回滚」
 *
 * 一行写语句在回滚事务里**不会报错**（SQLite 与 PostgreSQL 都是），于是接口会诚实
 * 地回 `影响 1 行`，而库里什么都没变。那比分页显示错还坏：用户以为改好了。
 * 所以「能不能写」必须在**进事务之前**由权限点决定，写就是真写。
 */
import type { DbConnection, DbDialect } from '@zjarlin/grm-db/contract'
import { ROW_ALIAS, probeLimitOf, transactionPlanOf } from './quoting.ts'
import { analyzeStatement, wrapForRowLimit, type SqlStatementAnalysis } from './statement.ts'
import { normalizeRow, type DbxRow } from './rows.ts'

/** 允许执行的语句种类（`read-into` / `unknown` / `session` 永远不在其中 —— 前两者见判定，后者恒拒）。 */
export type SqlStatementKindAllowed = 'read' | 'meta' | 'write' | 'ddl'

/** 权限码。三个层级，**写权限不隐含 DDL 权限**。 */
export const READ_PERMISSION = 'system:dbx:read'
export const WRITE_PERMISSION = 'system:dbx:write'
export const DDL_PERMISSION = 'system:dbx:ddl'

/** 默认与上界。`MAX_LIMIT` 取「浏览器表格还吃得下」的量级，不是数据库的极限。 */
export const DEFAULT_LIMIT = 200
export const MAX_LIMIT = 5000

/**
 * 一次查询的请求 —— **只有用户能决定的两件事**。
 *
 * 「允许哪些种类」不在请求里：那是服务端从权限点算出来的，客户端传什么都不能采信
 * （写在请求体里就等于让前端自报权限）。它在 {@link ExecuteOptions} 里。
 */
export interface QueryRequest {
  readonly sql: string
  readonly limit?: number | undefined
}

/** 一次查询的结果。字段全可 JSON 化（见 `./rows.ts`）。 */
export interface QueryOutcome {
  readonly columns: readonly string[]
  /** 行是**按列序的值数组**（重名列不会互相覆盖，见 `./rows.ts`）。 */
  readonly rows: readonly DbxRow[]
  /** 返回的行数（不含为探边界多读的那一行）。写语句不带 `RETURNING` 时为 0。 */
  readonly rowCount: number
  /** 写语句影响的行数；读语句是 `0`。 */
  readonly affectedRows: number
  readonly elapsedMs: number
  /** 有更多行没取回来。 */
  readonly truncated: boolean
  /** 非致命提示（无结果集、语句被截断、执行时长超阈值……）。 */
  readonly notices: readonly string[]
  /** 实际执行的语句（包了一层之后的样子）；诊断用，也让用户能看见我们改了什么。 */
  readonly executedSql: string
  /** 失败原因（判据拒绝或库侧报错）；成功是 `null`。见 `shared/index.ts` 的 `failure`。 */
  readonly failure: SqlQueryFailure | null
}

/**
 * 一次失败的原因（与 `shared/index.ts` 的同名类型同一份取值，字段必须一致）。
 *
 * 在这里重复声明一次而不是 `import type`：本模块是**后端实现**，`shared/` 那一份是
 * **协议**。两者同形，但「谁先变」不同 —— 实现多一个诊断字段不该顺手改接口。
 * 服务层直接返回 `QueryOutcome`，两边一旦漂移 `tsc` 会在赋值处报错，不必靠人工比对。
 */
export interface SqlQueryFailure {
  readonly kind: 'rejected' | 'database'
  readonly message: string
  readonly hint: string
}

/** 一条语句被**判据**拒绝（用户看得懂、能自己改）。 */
export class StatementRejected extends Error {
  constructor(message: string, readonly hint: string) {
    super(message)
    this.name = 'StatementRejected'
  }
}

/** 执行口径。 */
export interface ExecuteOptions {
  readonly dialect: DbDialect
  readonly limit: number
  readonly timeoutMillis: number
  readonly allow: readonly SqlStatementKindAllowed[]
}

/**
 * 先静态判定，再执行。
 *
 * ## 失败不抛，装在结果里
 *
 * 两种失败都在 `failure` 字段里回来（理由见 `shared/index.ts` 的 `failure` 注释）：
 *
 * - {@link StatementRejected}：判据拒绝，`hint` 是**唯一**能解释「为什么不让跑」的字段；
 * - 驱动抛出的任何东西：原文照抄，我们只往 `hint` 补定位（SQLSTATE / 位置 / 细节）。
 *
 * 抛出去的代价是这段文案活不过三跳：路由层的 `onError` 把它包成
 * `{kind:'unknown'}`，旧协议适配器的 `normalizeError` 一律换成「服务器内部错误」，
 * 前端拦截器再弹一句通用提示。用户拿到四个字，而他要的是 `42703` 与列名。
 */
export async function executeQuery(
  connection: Pick<DbConnection, 'dialect' | 'query' | 'transaction'>,
  request: QueryRequest,
  options: ExecuteOptions,
): Promise<QueryOutcome> {
  const analysis = analyzeStatement(request.sql)
  const started = Date.now()
  try {
    return await run(connection, analysis, request, options, started)
  } catch (error) {
    return failureOutcome(analysis, error, Date.now() - started)
  }
}

/** 执行体。判据拒绝与驱动错误都由 {@link executeQuery} 统一收成 `failure`。 */
async function run(
  connection: Pick<DbConnection, 'dialect' | 'query' | 'transaction'>,
  analysis: ReturnType<typeof analyzeStatement>,
  request: QueryRequest,
  options: ExecuteOptions,
  started: number,
): Promise<QueryOutcome> {
  assertExecutable(analysis, options.allow)

  const limit = clampLimit(request.limit ?? options.limit)
  const writable = analysis.kind === 'write' || analysis.kind === 'ddl' || analysis.kind === 'read-into'
  // 包一层只在「可包」时做：`explain` / `show` / `pragma` 包了必炸（实测 PG `42601`、
  // sql.js 语法错），写语句包了也必炸（`42601`）。
  const probe = analysis.wrappable ? probeLimitOf(limit) : 0
  const executedSql = analysis.wrappable
    ? wrapForRowLimit(analysis.text, probe, ROW_ALIAS)
    : analysis.text

  const notices: string[] = []
  const captured = await runInTransaction(connection, {
    dialect: options.dialect,
    // 读：回滚（结构性保证）；写：提交（边界是权限点，不是事务）。
    commit: writable,
    timeoutMillis: options.timeoutMillis,
    run: async (session) => {
      const result = await session.query(executedSql)
      const rows = result.rows
      // 驱动的 columns 缺席时退回「第一行对象的键序」：自定义驱动可以不给它。
      const columns = result.columns ?? (rows[0] === undefined ? [] : Object.keys(rows[0]))
      return {
        columns,
        // `rows` 的元素类型是驱动声明的 `R extends object`；`normalizeRow` 按列名取值，
        // 只需要「是个对象」。转换点只有这一处，所以在这里收窄而不是把签名放宽成 `unknown`。
        rows: rows.map((row) => normalizeRow(row as Record<string, unknown>, columns)),
        rowCount: rows.length,
        affectedRows: rows.length > 0 ? rows.length : result.rowCount,
      }
    },
  })

  const elapsedMs = Date.now() - started
  // 截断判据只有一个：读回的行数超过 limit。可包语句靠外层 `limit+1` 让库少读一行；
  // 不可包的（`explain` / `show` / `pragma`）已经读全了，这里只是按同一个口径切。
  const truncated = captured.rows.length > limit
  const rows = captured.rows.slice(0, limit)
  if (truncated) {
    notices.push(analysis.wrappable
      ? `结果已截断到前 ${limit} 行`
      : `结果已截断到前 ${limit} 行（该语句不支持在外层加行数限制）`)
  }
  if (rows.length === 0 && captured.columns.length === 0) {
    notices.push(noResultSetNotice(analysis.kind, captured.affectedRows))
  }
  if (writable) notices.push(`已提交：影响 ${captured.affectedRows} 行`)
  return {
    columns: captured.columns,
    rows,
    rowCount: rows.length,
    // 读语句的 `affectedRows` **必须是 0**。
    //
    // 驱动的 `rowCount` 在 `select` 上是「返回了几行」（PG 的 `QueryResult.rowCount` 与
    // sql.js 那条 `rows.length > 0 ? rows.length : …` 都是这个意思），直接透传会让
    // `select 1` 回 `affectedRows: 1` —— 而协议里这一位的语义是「写语句影响了多少行」。
    // 后果不只是文案错：页面用 `affectedRows > 0 && columns.length === 0` 判「要不要显示
    // 『影响 N 行』」，而另一种消费方（导出、审计日志）会把它当成「写入了 N 行」。
    // 实测：`POST /system/dbx/query {"sql":"select 1 as a"}` 曾回 `affectedRows: 1`。
    affectedRows: writable ? captured.affectedRows : 0,
    elapsedMs,
    truncated,
    notices,
    executedSql,
    failure: null,
  }
}

/**
 * 失败结果：没有列、没有行，原因在 `failure`。
 *
 * `executedSql` 仍然给出**真正发出去的那句**（判据拒绝时是原文）：用户据它对照自己
 * 写的 SQL，比对着报错猜「是不是被改了」要快。`elapsedMs` 计到失败那一刻 ——
 * 超时查询的耗时有信息量（30 秒超时 vs 立刻语法错）。
 */
function failureOutcome(
  analysis: ReturnType<typeof analyzeStatement>,
  error: unknown,
  elapsedMs: number,
): QueryOutcome {
  const failure = error instanceof StatementRejected
    ? { kind: 'rejected' as const, message: error.message, hint: error.hint }
    : { kind: 'database' as const, message: messageOf(error), hint: driverHintOf(error) }
  return {
    columns: [],
    rows: [],
    rowCount: 0,
    affectedRows: 0,
    elapsedMs,
    truncated: false,
    notices: [],
    // 失败时给**用户写的那句**（去首尾空白），不给包了外层 limit 的那句：
    // 判据拒绝时外层根本没成型，而库侧报错的位置（`position`）是按原文算的 ——
    // 显示包过的那句会让「位置 33」指到一个用户看不到的字符上。
    executedSql: analysis.text.length > 0 ? analysis.text : '',
    failure,
  }
}

/** 驱动的错误原文。不是 `Error` 的值（`pg` 偶尔抛字符串）用 `String()` 兜住。 */
function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

/**
 * 驱动错误里的定位信息。
 *
 * 三个字段都来自 `pg` 的错误对象（`code` / `position` / `detail` / `hint`），而 sql.js
 * 只给一句 `near "x": syntax error` —— 那时本函数返回空字符串，页面就只显示原文。
 * **不改写原文**：`42703` 那句英文是 PostgreSQL 文档里的原话，翻译一遍只会让人
 * 搜不到；我们补的是它没说的部分（错误码与偏移）。
 */
function driverHintOf(error: unknown): string {
  if (error === null || typeof error !== 'object') return ''
  const fields = error as Record<string, unknown>
  const code = typeof fields.code === 'string' ? fields.code : undefined
  const position = typeof fields.position === 'string' || typeof fields.position === 'number'
    ? String(fields.position)
    : undefined
  const detail = typeof fields.detail === 'string' ? fields.detail : undefined
  const hint = typeof fields.hint === 'string' ? fields.hint : undefined
  const parts: string[] = []
  if (code !== undefined) parts.push(`错误码 ${code}`)
  if (position !== undefined) parts.push(`位置 ${position}`)
  if (detail !== undefined) parts.push(detail)
  if (hint !== undefined) parts.push(hint)
  return parts.join('\n')
}

/** `limit` 的合法范围：`0` 与负数没有意义。 */
function clampLimit(limit: number): number {
  if (!Number.isFinite(limit)) return DEFAULT_LIMIT
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(limit)))
}

/**
 * 在一个事务里跑 `run`，按 `commit` 决定提交还是回滚。
 *
 * ## 回滚是怎么做到的（以及为什么不能自己发 `rollback`）
 *
 * 连接的 `transaction()` 在**正常返回时 COMMIT**、抛错时 ROLLBACK。只读语句要的是后者，
 * 而它本身不会抛错。所以抛一个**哨兵**让它走错误路径，再在下面把哨兵吞掉 ——
 * 手发 `rollback` 会与随后的驱动回滚撞上，报 `cannot rollback - no transaction is active`
 * （实测），而那条错误会盖住真正的结果。
 *
 * 哨兵不可能是业务错误：它是本作用域里的一个 `Symbol`，跨模块拿不到。
 */
async function runInTransaction<T>(
  connection: Pick<DbConnection, 'transaction'>,
  options: {
    readonly dialect: DbDialect
    readonly commit: boolean
    readonly timeoutMillis: number
    readonly run: (session: {
      query<R extends object>(text: string): Promise<{ rows: R[]; rowCount: number; columns?: readonly string[] }>
    }) => Promise<T>
  },
): Promise<T> {
  const plan = transactionPlanOf(options.dialect, {
    write: options.commit,
    timeoutMillis: options.timeoutMillis,
  })
  const ROLLBACK_SENTINEL = Symbol('zjarlin.dbx.rollback')
  let captured: T | undefined
  const handler = async (session: {
    query<R extends object>(text: string): Promise<{ rows: R[]; rowCount: number; columns?: readonly string[] }>
  }): Promise<never> => {
    for (const statement of plan.begin) await session.query(statement)
    captured = await options.run(session)
    if (!options.commit) throw ROLLBACK_SENTINEL
    // 提交路径：正常返回 ⇒ 驱动 `transaction()` 会 COMMIT。
    return undefined as never
  }
  try {
    // 两个重载（`DbSession` / `OrmSession`）的实参形状由 `ctx` 决定，这里只要 `query`，
    // 所以用 `never` 桥接 —— 与两个驱动的 `transaction` 实现里同一条理由。
    await connection.transaction(handler as never)
  } catch (error) {
    if (error === ROLLBACK_SENTINEL) return captured as T
    throw error
  }
  return captured as T
}

/**
 * 静态判据：能不能跑。
 *
 * 顺序有意：先说「多语句」再说种类 —— 用户粘两条语句时第一条通常是读，若先判种类
 * 会得到「可以跑」然后静默只跑第一条，那是最坏的答案（见 `./statement.ts` 文件头）。
 */
function assertExecutable(analysis: SqlStatementAnalysis, allow: readonly SqlStatementKindAllowed[]): void {
  if (analysis.text.length === 0) {
    throw new StatementRejected('语句是空的', '写一条 SQL 再执行')
  }
  if (analysis.multiple) {
    throw new StatementRejected(
      '一次只能执行一条语句',
      '分号后面还有内容。请逐条执行 —— SQLite 会静默只跑第一条，那样你以为写了、其实没写',
    )
  }
  if (analysis.kind === 'unknown') {
    throw new StatementRejected(
      '认不出这条语句是什么',
      '支持 select / with / values / table / explain / show / pragma / insert / update / delete 与常见 DDL；'
        + '方言扩展语法请单独拿原文再确认一次',
    )
  }
  // 会话级语句**不按权限放行**：它们的副作用不随回滚消失，而连接是整个应用共用的。
  // 判据写在 `statement.ts` 的 `session` 那一段（含实测表）。放在权限判定**之前**，
  // 因为「有没有 DDL 权限」对它们根本不是问题 —— 有权限也不该让所有人的连接变成只读。
  if (analysis.kind === 'session') {
    throw new StatementRejected(
      '这条语句会改连接级状态，工作台不执行',
      '事务、挂库与赋值形式的 `pragma` 不随回滚撤销，而这条连接与整个应用共用 ——'
        + '执行一次 `pragma query_only = 1` 会让登录、登记、所有写入一起失效，直到重启进程。'
        + '只读内省的 `pragma`（`table_info` / `table_list` / `index_list` …）仍然可用',
    )
  }
  // `read-into` 会建表：权限按 DDL 判，但错误文案要说清它是什么（见 `statement.ts` 的
  // `read-into` 那一段：PG 报的是 `42601`，那句话对用户毫无意义）。
  if (analysis.kind === 'read-into') {
    if (!allow.includes('ddl')) {
      throw new StatementRejected(
        '`select … into` 会建表，需要结构变更权限',
        `需要 ${DDL_PERMISSION} 权限；只读账号请把 into 去掉，或改用 create table … as select …`,
      )
    }
    return
  }
  if (analysis.kind === 'read') return
  if (!allow.includes(analysis.kind as SqlStatementKindAllowed)) {
    throw new StatementRejected(
      `当前账号不能执行${KIND_LABELS[analysis.kind] ?? analysis.kind}语句`,
      `需要 ${requiredPermissionOf(analysis.kind)} 权限`,
    )
  }
}

const KIND_LABELS: Readonly<Record<string, string>> = {
  write: '写入（insert / update / delete）',
  ddl: '结构变更（create / alter / drop）',
  meta: '元语句（explain / show / set / 只读 pragma）',
  session: '会话级（事务 / 挂库 / pragma 赋值）',
}

function requiredPermissionOf(kind: string): string {
  if (kind === 'ddl') return DDL_PERMISSION
  return WRITE_PERMISSION
}

/**
 * 没有结果集时那句提示。
 *
 * `set` 与只读 `pragma` 在 sql.js 上一列都没有，PostgreSQL 的 `INSERT` 不带
 * `RETURNING` 也一样。不说一句的话页面上是一片空白，用户会以为查询失败 ——
 * 而它其实成功了。
 */
function noResultSetNotice(kind: string, affectedRows: number): string {
  if (kind === 'read') return '这条语句返回了 0 行'
  if (kind === 'write') return `执行成功，影响 ${affectedRows} 行（没有 RETURNING 就没法回读）`
  return '这条语句不返回结果集（执行成功）'
}
