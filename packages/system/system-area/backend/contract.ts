/**
 * 地区树消费的数据库契约。
 *
 * 本包**不手写 SQL**：地区只有四个列，TypeORM 生成的
 * `SELECT ... FROM "system_area" "Area" WHERE ...` 已经够了。`id` / `parent_id` 是
 * 32 位 `integer` 而不是雪花 `bigint`，所以**不需要** `CAST`（`entity-model` 的
 * `column.ts` 记录了「为什么 19 位 bigint 必须 CAST」）。
 *
 * 类型直接取 `DbConnection` 的子集，而不是手写一份「结构类型」：
 * 之前那版手抄了 `find` / `findOne` / `update` 的签名，于是 `select?: readonly string[]`
 * 与 TypeORM 真实的 `FindOptionsSelectByString<T>`（可变 `string[]`）不兼容 ——
 * 真 `DbConnection` 传不进来，而错的地方是一份**与实现无关的副本**。
 * 契约要么指向真实类型，要么就会随库升级悄悄失真。
 *
 * 为什么可以 import `@zjarlin/platform-db/backend`（会带进 typeorm 的类型）：
 * `frontend/` 从不 import `backend/`——它只 import `@zjarlin/system-api/system/area`
 * 走 HTTP。`system-auth`、`system-database` 早已按同样方式取 `DbConnection` 类型。
 * `import type` 在 `verbatimModuleSyntax` 下被完全擦除，不会进前端产物。
 */
import type { DbConnection, DbSession } from '@zjarlin/platform-db/backend'

/** 同一事务会话内的能力（`manager()` 与池上那次调用**同一会话**）。 */
export type AreaDbSession = DbSession

/**
 * 本包需要的连接表面。
 *
 * `Pick` 三项而不是 `DbConnection` 整体：`query` / `setEntities` 不该出现在
 * 地区的实现里 —— 少了这把刀，就没人会「顺手」再写一条 SQL 绕过实体。
 */
export type AreaDbConnection = Pick<DbConnection, 'dialect' | 'manager' | 'transaction'>

/**
 * 树节点。
 *
 * `id` / `parentId` 是**十进制字符串**：Kotlin `BaseSnowflakeId` 与平台 Jackson
 * 都给 `Long` 装了 `ToStringSerializer`，同一个 id 在协议里从来不是 number。
 * 前端 `el-table-v2` 的 `expand-column-key="id"` 也按值比较，字符串与数字混用会让
 * 展开状态错位。
 */
export interface AreaNode {
  readonly id: string
  readonly name: string
  readonly type: number
  readonly parentId: string | null
  /** 是否叶子节点；与 Kotlin `@Formula(dependencies = ["children"])` 同义。 */
  readonly leafFlag: boolean
  readonly children: readonly AreaNode[]
}

/** 面包屑响应；字段与 Kotlin `get("/breadcrumb")` 的 `mapOf` 逐字对齐。 */
export interface AreaBreadcrumb {
  readonly nodeId: string
  readonly nodes: readonly AreaNode[]
  readonly breadcrumbText: string
}

/** `PUT /change-parent` 的入参。 */
export interface AreaChangeParentCommand {
  readonly nodeId: string
  readonly parentId: string | null
}

/** `PUT /move` 的入参。 */
export interface AreaMoveCommand {
  readonly sourceId: string
  readonly targetId: string
  readonly dropType: string
}

/**
 * 地区能力契约。
 *
 * 宿主与 REST 适配器只依赖这五个语义，不接触 SQL、方言或表名。
 */
export interface AreaApi {
  /** 整棵地区树；`keyword` 命中时保留祖先链。 */
  tree(keyword?: string | null): Promise<readonly AreaNode[]>
  /**
   * 按「IP」取地区名。
   *
   * 语义与 Kotlin `get("/get-by-ip")` 完全一致：把 `ip` 解析成整数后当作地区编号
   * `findById(id)`。名字叫 IP，实际是编号查名 —— 保留这个名字是为了不改前端契约。
   * 查不到返回 `null`（Kotlin 回 `NullBody` → 信封 `data: null`）。
   */
  nameByIp(ip: string): Promise<string | null>
  breadcrumb(nodeId: string): Promise<AreaBreadcrumb>
  changeParent(command: AreaChangeParentCommand): Promise<boolean>
  move(command: AreaMoveCommand): Promise<boolean>
}
