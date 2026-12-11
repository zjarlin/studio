/**
 * 工作台的后端实现：把「左树 / 列 / 执行 / 能力」四件事落到**宿主唯一那条**
 * `GRM_DB` 连接上。
 *
 * ## 为什么共用业务的连接，而不是按需再开一个
 *
 * 这是本轮最重要的一个决定，两个方向都实测过：
 *
 * | 方案 | 好处 | 代价 |
 * | --- | --- | --- |
 * | 共用宿主连接 | 零配置；连接串/凭据只此一份；SQLite 内存库「就是业务那份」 | 工作台能看见业务数据（本来就是这个用途）；会话级语句必须拒（见 `statement.ts` 的 `session`） |
 * | 新开一条连接 | 隔离 | 要再存一份凭据（违反「不硬编码」）；SQLite 上是**第二份内存库**，看到的表与业务不同 |
 *
 * 后者的最后一句是决定性的：本仓的 SQLite 部署是「一份内存库 + 定时落盘」，
 * 再开一条连接等于打开另一份空的库 —— 用户会看到 0 张表，而左边菜单里全是数据。
 * 所以共用，并把「哪些语句不能跑」在判据层说清楚。
 *
 * ## 权限：写与 DDL 分开，且**不吃通配符的字面值**
 *
 * 三个权限点互不隐含（见 `shared/index.ts`）。而平台超管拿到的不是
 * `system:dbx:*` 这种模式串，而是两个**字面**通配符：
 *
 * ```
 * permissions: ['*:*']            // 登录快照（system-auth 的 LEGACY_LOGIN_WILDCARD）
 * permissions: ['*:*:*']          // 旧客户端通配码（snapshotPermissions 补的）
 * roles:       ['super_admin', …] // 角色侧
 * ```
 *
 * `hasAnyGrant()` 是**精确匹配**（`Set.has`），所以只写 `required` 里带上
 * `'*:*'` / `'*:*:*'` 是不够的 —— 那会把「要求某个权限」变成「要求拥有通配符」。
 * 反过来只判 `required` 会让超管什么都做不了（实测：`permissions: ['*:*']`，
 * `hasAnyGrant(principal, ['system:dbx:read'])` === **false**）。
 *
 * 所以这里用一张**显式的允许名单**：`required` 里的任一项命中，或主体拥有
 * 两个通配符之一，或角色里有 `super_admin`。
 */

import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { platformError, type HttpContext, type LoginPrincipal } from '@zjarlin/platform-http-contract/shared'
import { listColumns, listTables, type ColumnEntry, type TableEntry } from '../catalog.ts'
import {
  DEFAULT_LIMIT,
  DDL_PERMISSION,
  MAX_LIMIT,
  READ_PERMISSION,
  WRITE_PERMISSION,
  executeQuery,
  type QueryOutcome,
  type SqlStatementKindAllowed,
} from '../execute.ts'
import { analyzeStatement } from '../statement.ts'
import type {
  SqlColumnSummary,
  SqlQueryRequest,
  SqlQueryResult,
  SqlStatementKind,
  SqlTableSummary,
  SqlWorkbenchHealth,
} from '../../shared/index.ts'

/**
 * 单条语句的超时。
 *
 * 30 秒是「比业务查询宽松、但仍然会回来」的量级：业务查询的池参数是 10 秒
 * （`tgm-ext` 的 `statement_timeout`），而手写 SQL 里带聚合/窗口函数的查询
 * 常常要十几秒。**不改池参数**（那会波及所有业务查询），只在事务里
 * `SET LOCAL statement_timeout`（见 `quoting.ts`）。
 *
 * SQLite 侧它只影响「报告什么」，不中断执行 —— 驱动是同步的
 * （见 `execute.ts` 的超时那一段）。
 */
export const QUERY_TIMEOUT_MILLIS = 30_000

/** 超管在 `permissions` 里的两个**字面**通配符（不是模式串，见文件头）。 */
const WILDCARD_PERMISSIONS = ['*:*', '*:*:*'] as const
/** 超管角色名。与 `system-auth` 的 `SUPER_ADMIN_ROLE` 同值。 */
const SUPER_ADMIN_ROLE = 'super_admin'

/**
 * 本包需要的连接表面。
 *
 * `Pick` 三位而不是整个 `Db`：工作台只用「方言 + 查询 + 事务」，
 * `writes()` / `modelNamed()` / `useDriver()` 出现在这里就等于给「顺手再建一个模型」
 * 留了口子。类型上收窄之后，想多用一位就得改这一行 —— 那是一次需要解释的变更。
 */
export type SqlWorkbenchDb = Pick<Db, 'connection' | 'dialect' | 'client'>

/** 工作台能力契约（与 `shared/index.ts` 的抽象类同形，但带上 `context` 的入参）。 */
export interface SqlWorkbenchApi {
  tables(context: HttpContext): Promise<readonly SqlTableSummary[]>
  columns(context: HttpContext, table: string): Promise<readonly SqlColumnSummary[]>
  query(context: HttpContext, request: unknown): Promise<SqlQueryResult>
  health(context: HttpContext): Promise<SqlWorkbenchHealth>
}

/**
 * 工作台服务。
 *
 * `@Single()`（类自身做 token）—— Controller 用 `@inject(SqlWorkbenchService)` 拿它；
 * 端口与实现的分离见 `shared/index.ts` 的抽象类注释。
 */

/** 目录内省走 `rawSql`，不走连接上的对象行查询。 */
function catalogOf(db: SqlWorkbenchDb) {
  return {
    dialect: db.connection().dialect,
    rawSql: (text: string, params?: readonly unknown[]) => db.client().rawSql(text, params ?? []),
  }
}

@Single()
export class SqlWorkbenchService implements SqlWorkbenchApi {
  constructor(@inject(GRM_DB) private readonly db: SqlWorkbenchDb) {}

  async tables(context: HttpContext): Promise<readonly SqlTableSummary[]> {
    this.authorize(context, READ_PERMISSION)
    const entries = await listTables(catalogOf(this.db))
    return entries.map((entry) => toSummary(entry))
  }

  async columns(context: HttpContext, table: string): Promise<readonly SqlColumnSummary[]> {
    this.authorize(context, READ_PERMISSION)
    if (table.trim().length === 0) {
      throw platformError('validation', '表名不能为空')
    }
    const entries = await listColumns(catalogOf(this.db), table)
    return entries.map((entry) => toColumnSummary(entry))
  }

  /**
   * 执行一句 SQL。
   *
   * ## 为什么第一句是 `authorize(READ)` 而不是直接取 `allowedKinds()`
   *
   * 这两者几乎等价，但**不等价于同一个状态码**：无权限主体的 `allowedKinds()` 是
   * `[]`，语句判据随后会把一切都拒成 `failure: { kind: 'rejected' }` —— 也就是
   * **HTTP 200 + 「这句 SQL 被拒了」**。而用户实际遇到的是「我不该在这个页面上」，
   * 应该 403。`shared/index.ts` 的 {@link SqlQueryFailure} 注释把这条界线写死了：
   * 权限不足是 403，不是「这句 SQL 有问题」。
   *
   * 与 `tables()` / `columns()` 同一条前置，还额外挡住一个更隐蔽的形态：
   * `health().allows === []` 时页面本来就不显示「执行」按钮，但**按钮不显示不是
   * 权限**——直接打端点的人绕得过去，若这里不前置，他会拿到 200 并在失败面板里
   * 读到「需要 system:dbx:write 权限」，而那句 SQL 可能是 `select 1`。
   *
   * 判据层仍然保留（`allow` 传下去）：它管的是**已有 read 的人**能跑到哪一层
   * （有 read 无 write 时 `insert` 该被拒），与「有没有资格站在这里」是两件事。
   */
  async query(context: HttpContext, request: unknown): Promise<SqlQueryResult> {
    this.authorize(context, READ_PERMISSION)
    const allow = this.allowedKinds(context)
    const parsed = queryRequestOf(request)
    const connection = this.db.connection()
    const outcome: QueryOutcome = await executeQuery(
      connection,
      { sql: parsed.sql, limit: parsed.limit },
      {
        dialect: this.db.dialect(),
        limit: DEFAULT_LIMIT,
        timeoutMillis: QUERY_TIMEOUT_MILLIS,
        allow,
      },
    )
    return outcome
  }

  async health(context: HttpContext): Promise<SqlWorkbenchHealth> {
    // 健康检查**不要求** read 权限：页面要在「没有任何权限」时也能显示
    // 「你没有访问权限」，而不是弹一个 403 让用户以为系统坏了。
    // 它返回的都是结构性事实（方言 / 上限 / 权限快照），没有一条是数据。
    return {
      dialect: this.db.dialect(),
      defaultLimit: DEFAULT_LIMIT,
      maxLimit: MAX_LIMIT,
      timeoutMillis: QUERY_TIMEOUT_MILLIS,
      allows: this.allowedKinds(context),
    }
  }

  /**
   * 本主体能执行哪些种类。
   *
   * 顺序是**权限层级从低到高**，页面按它决定按钮：没有 `read` 时连「执行」都不显示。
   * `read` 是隐含的：有写权限的人当然能读（否则「写完没法确认」）。
   *
   * `session` 与 `unknown` **永远不在**返回值里 —— 这不是权限问题，
   * 见 `statement.ts` 的 `session` 那一段。
   */
  private allowedKinds(context: HttpContext): readonly SqlStatementKindAllowed[] {
    const kinds: SqlStatementKindAllowed[] = []
    if (this.granted(context, READ_PERMISSION)) kinds.push('read', 'meta')
    if (this.granted(context, WRITE_PERMISSION)) kinds.push('write')
    if (this.granted(context, DDL_PERMISSION)) kinds.push('ddl')
    return kinds
  }

  /** 有 `read` 才允许看表清单 / 列 / 执行读语句；否则 403。 */
  private authorize(context: HttpContext, permission: string): void {
    if (!this.granted(context, permission)) {
      throw platformError('authorization', '没有 SQL 工作台的访问权限')
    }
  }

  /**
   * 主体是否被授予某个权限码。
   *
   * 判据三档，任一命中即通过（见文件头「权限」那一段的实测）：
   *
   * 1. 精确持有该权限码；
   * 2. 持有 `*:*` 或 `*:*:*`（**字面**通配符，不是模式匹配）；
   * 3. 角色里有 `super_admin`。
   *
   * 不判「空 required」：这个函数只被上面那几个具体权限码调用，
   * 没有「什么都不要求」的语义。要那种语义就别调它。
   */
  private granted(context: HttpContext, permission: string): boolean {
    const principal = context.principal
    if (principal === undefined || principal === null) return false
    return grantedOf(principal, permission)
  }
}

/**
 * 纯函数形式的判据（导出来给用例与前端 `health` 的语义对齐）。
 *
 * 放在类外面是因为它没有状态：`principal` 进、布尔出。这也让「超管到底能不能用」
 * 这条判据可以在**不建容器、不连库**的情况下被钉住 —— 它正是一个纯函数。
 */
export function grantedOf(principal: LoginPrincipal, permission: string): boolean {
  if (principal.permissions.includes(permission)) return true
  if (WILDCARD_PERMISSIONS.some((wildcard) => principal.permissions.includes(wildcard))) return true
  return principal.roles.includes(SUPER_ADMIN_ROLE)
}

/**
 * 请求体 → `{sql, limit}`。
 *
 * 两条判据在**路由层与执行层之间**，各自有理由：
 *
 * 1. `sql` 必须是字符串。让它过到执行层的话，`analyzeStatement()` 会拿到一个
 *    非字符串并对它调 `.trim()` —— 那是 500 而不是 400。
 * 2. `limit` 只接受有限数字。字符串 `'100'` 也**不收**：那是「客户端把
 *    `el-input` 的原文直接发上来了」，而静默 `Number()` 会让「上限写错」
 *    永远不暴露。省略与 `undefined` 等价（用默认值）。
 */
function queryRequestOf(request: unknown): { sql: string; limit: number | undefined } {
  const body = (request ?? {}) as Record<string, unknown>
  const sql = body.sql
  if (typeof sql !== 'string') {
    throw platformError('validation', '请求参数 sql 必须是字符串')
  }
  if (sql.trim().length === 0) {
    throw platformError('validation', 'SQL 不能为空')
  }
  const limit = body.limit
  if (limit === undefined || limit === null) return { sql, limit: undefined }
  if (typeof limit !== 'number' || !Number.isFinite(limit)) {
    throw platformError('validation', '请求参数 limit 必须是数字')
  }
  return { sql, limit }
}

/** 内省的 `TableEntry` → 协议形状。两者字段一一对应，转换点单列是为了让「协议」独立于「内省」。 */
function toSummary(entry: TableEntry): SqlTableSummary {
  return { table: entry.table, columnCount: entry.columnCount, primaryKey: entry.primaryKey }
}

/** 同上：`ColumnEntry` → 协议形状。 */
function toColumnSummary(entry: ColumnEntry): SqlColumnSummary {
  return {
    name: entry.name,
    dataType: entry.dataType,
    nullable: entry.nullable,
    default: entry.default,
    primaryKey: entry.primaryKey,
    generated: entry.generated,
  }
}

/**
 * 只是为了让「`SqlStatementKind` 有两个来源」这件事在编译期对得上：
 * `statement.ts` 的 `SqlStatementKind` 与 `shared/index.ts` 的同名类型必须是同一组值。
 *
 * 写成函数而不是类型断言：它会真的被求值，所以「加了一个 kind 却忘了同步协议」
 * 在 `bun test` 里就红，而不是等到前端画出「未知类别」。
 */
export function assertKindContract(kinds: readonly SqlStatementKind[]): readonly string[] {
  const known: readonly SqlStatementKind[] = ['read', 'read-into', 'write', 'ddl', 'meta', 'unknown']
  const missing = kinds.filter((kind) => !known.includes(kind))
  if (missing.length > 0) {
    throw new Error(`shared 的 SqlStatementKind 与 statement.ts 不一致：${missing.join('、')}`)
  }
  return kinds
}

/** `SqlStatementKind` 在协议里出现的全集：给用例与前端做穷尽性检查。 */
export const ALL_STATEMENT_KINDS: readonly SqlStatementKind[] = [
  'read',
  'read-into',
  'write',
  'ddl',
  'meta',
  'unknown',
]

/**
 * 单条语句的静态判定（导出给诊断页与用例）。
 *
 * 页面上「这句会不会被拒」的预判与后端必须同源 —— 两处各写一份正则，
 * 第一次漏项就是「前端说能跑、后端拒了」。
 */
export function analyzeSql(sql: string): ReturnType<typeof analyzeStatement> {
  return analyzeStatement(sql)
}
