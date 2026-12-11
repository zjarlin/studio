/**
 * SQL 工作台的契约：页面对着这五个语义编程，不认识表名、方言、URL 与传输层。
 *
 * ## 为什么契约在 `shared/` 而不在 `backend/`
 *
 * 同一份类型有**两个**消费方：后端服务（实现它）与前端页面（消费它）。
 * 把它放进 `backend/` 会让页面 import 后端源码 —— 那条边会被
 * `frontend-architecture-check` 拦下（页面不得持有传输层/后端）。
 * 放进 `shared/` 之后，页面只认 `.ts` 类型与一个抽象类 token，
 * 具体实现在 `shared/api.ts`（HTTP）与 `backend/service/`（真查库）。
 *
 * ## 为什么请求/响应都是「数据」而不是「行对象」
 *
 * 行是**按列序的值数组**，不是 `Record<string, 值>`。判据在 `backend/rows.ts`
 * 的文件头：`select 1 as a, 2 as a` 是合法 SQL，对象行只能留一个键，
 * 于是「两列显示同一个数」—— 那是驱动的信息损失被包装成页面缺陷。
 * 数组 + `columns` 按列序一一对应，至少不会错位。
 */

/** 一行结果：按列序的值。二进制/时间/JSON 都已经归一成文本（见 `backend/rows.ts`）。 */
export type SqlRow = readonly (string | number | boolean | null)[]

/**
 * 左树里的一张表。
 *
 * `primaryKey` 只在**单列主键**时给出：复合主键在这里没有可表达的位置，
 * 而工作台也不需要它（不做行级编辑），所以不编一个 `'a, b'` 之类的假值 ——
 * 那会让「点一下按主键排序」生成一条错 SQL。
 */
export interface SqlTableSummary {
  readonly table: string
  readonly columnCount: number
  readonly primaryKey: string | null
}

/** 一列的库侧事实（只读展示用，与 `tgm-ext` 的内省同源，但不含登记语义）。 */
export interface SqlColumnSummary {
  readonly name: string
  readonly dataType: string
  readonly nullable: boolean
  /** 库侧默认值原文；没有默认值是 `null`。 */
  readonly default: string | null
  readonly primaryKey: boolean
  /** 值由库生成（自增 / identity / serial），客户端不给值时由库补。 */
  readonly generated: boolean
}

/** 一次查询请求。 */
export interface SqlQueryRequest {
  readonly sql: string
  /**
   * 最多取回多少行；省略时用服务端默认值。
   *
   * 它是**上界**而不是「分页」：工作台一次只取一屏，超出部分由 `truncated`
   * 告知，不做游标翻页 —— 翻页需要稳定的排序，而用户的 SQL 未必有。
   */
  readonly limit?: number
}

/**
 * 一次查询结果。
 *
 * 与 `backend/execute.ts` 的 `QueryOutcome` 同形；单独声明一份是因为**协议**
 * 与**实现**的稳定期不同：改实现不该顺手改接口，反之亦然。
 * 两边的字段名必须一致（服务层直接返回 `QueryOutcome`，类型检查会兜住）。
 */
export interface SqlQueryResult {
  readonly columns: readonly string[]
  readonly rows: readonly SqlRow[]
  readonly rowCount: number
  /** 写语句影响的行数；读语句是 0。 */
  readonly affectedRows: number
  readonly elapsedMs: number
  /** 还有更多行没取回来。 */
  readonly truncated: boolean
  /** 非致命提示（无结果集 / 已截断 / 已提交影响 N 行）。 */
  readonly notices: readonly string[]
  /** 实际执行的语句（含我们加的外层限行），让用户能看见我们改了什么。 */
  readonly executedSql: string
  /**
   * 这次执行失败了（判据拒绝或库侧报错）；`null` 表示成功。
   *
   * ## 为什么失败是**结果**而不是 HTTP 错误
   *
   * 工作台的主要用法就是「写一句、跑一下、看它报什么」。失败若走 HTTP 错误通道，
   * 这条链路上**每一层**都会改写一次文案：
   *
   * | 中间层 | 它把 `42703 column "x" does not exist` 变成 |
   * | --- | --- |
   * | `platform-http` 的 `onError` | `{ kind: 'unknown', status: 500 }` |
   * | `LegacyHttpApplication.errorResponse` | `服务器内部错误`（`normalizeError` 恒返回这一句） |
   * | `@zjarlin/http` 拦截器 | `ElNotification` 弹一句 + `reject(new Error(msg))` |
   *
   * 到页面上只剩四个字，而排查需要的恰恰是原文与位置。判据拒绝更糟：它的 `hint`
   * （「执行一次 `pragma query_only = 1` 会让登录、登记一起失效」）是**唯一**能让
   * 用户知道为什么不让跑的东西，错误通道里没有字段能装它。
   *
   * 所以失败按正常结果回来：`rows` / `columns` 为空，原因在 {@link SqlQueryFailure}。
   * 权限不足仍是 HTTP 403 —— 那不是「这句 SQL 有问题」，是「你不该在这里」。
   */
  readonly failure: SqlQueryFailure | null
}

/**
 * 一次失败的原因。
 *
 * `kind` 的两档**不能合并**：
 *
 * - `rejected` 是**我们**拒的（语句判据 / 权限点数），用户可以照着 `hint` 改；
 * - `database` 是**库**报的（语法错、列不存在、超时、锁等待），`message` 是驱动原文，
 *   我们只往 `hint` 里补定位信息（SQLSTATE / 位置 / 细节）。把后者说成「语句被拒绝」
 *   会让用户去翻权限配置，而真正的问题是少了一个逗号。
 */
export interface SqlQueryFailure {
  readonly kind: 'rejected' | 'database'
  /** 给人看的一句话。`database` 时是驱动原文，不改写。 */
  readonly message: string
  /** 定位信息；没有可补充的时候是空字符串。 */
  readonly hint: string
}

/**
 * 工作台的能力与权限快照。
 *
 * 页面据它决定按钮的可用性：只读账号看不见「执行」之外的任何东西，
 * 而没有 DDL 权限时连提示都不该出现（否则用户点了才知道不行）。
 */
export interface SqlWorkbenchHealth {
  /** 当前连接的方言（`'postgres'` / `'sqlite'`）。 */
  readonly dialect: string
  /** 服务端默认行数上限。 */
  readonly defaultLimit: number
  /** 行数上界（超过请求值会被夹到这一档）。 */
  readonly maxLimit: number
  /** 单条语句的超时（毫秒）。 */
  readonly timeoutMillis: number
  /** 本主体被允许的语句种类，取自权限点。 */
  readonly allows: readonly SqlStatementKind[]
}

/** 语句类别（与 `backend/statement.ts` 的 `SqlStatementKind` 同一份取值）。 */
export type SqlStatementKind = 'read' | 'read-into' | 'write' | 'ddl' | 'meta' | 'unknown'

/**
 * 结构变更 / 写入的权限码。
 *
 * 三个层级**互不隐含**：`write` 不给 DDL，`ddl` 不给 write。理由是它们对应
 * 三种不同的风险（改数据 / 改结构 / 什么都不改），而工作台是这个应用里
 * 唯一能手工执行任意 SQL 的入口 —— 把三者合成一个权限点，等于「要只读也得
 * 先给写权限」。
 */
export const SQL_READ_PERMISSION = 'system:dbx:read'
export const SQL_WRITE_PERMISSION = 'system:dbx:write'
export const SQL_DDL_PERMISSION = 'system:dbx:ddl'

/**
 * 工作台服务契约。
 *
 * 页面对着这四个方法编程；`shared/api.ts` 把它实现成 HTTP，后端把它实现成
 * 「拿宿主那条 `GRM_DB` 连接真查」。
 */
export abstract class SqlWorkbenchService {
  /** 当前连接上有哪些用户表。 */
  abstract tables(): Promise<readonly SqlTableSummary[]>
  /** 一张表的列。表不存在时返回空数组（不抛：左树会先列一遍表，点到已删的表是常态）。 */
  abstract columns(table: string): Promise<readonly SqlColumnSummary[]>
  /** 执行一条（已由服务端判过类别与权限的）SQL。 */
  abstract query(request: SqlQueryRequest): Promise<SqlQueryResult>
  /** 方言、行数上限与权限快照。 */
  abstract health(): Promise<SqlWorkbenchHealth>
}
