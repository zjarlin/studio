/**
 * 地区树消费的最小数据库契约。
 *
 * 刻意不 import `@zjarlin/platform-db`：这一半与 `system-runtime-crud` 同一手法，
 * 用结构类型描述「能跑参数化 SQL」即可。原因是本包同时有 `frontend/` 半边，
 * 前端的类型检查与打包不该为了一个后端类型去解析 TypeORM 的 `fs` / `net`。
 */

/** 单次参数化查询的返回。 */
export interface AreaDbQueryResult<R extends object = Record<string, unknown>> {
  readonly rows: R[]
  /** 实际影响行数；`update` 用它判断命中没有，不是看 `rows.length`。 */
  readonly affected: number
}

/** 同一事务会话内的参数化查询。 */
export interface AreaDbSession {
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<AreaDbQueryResult<R>>
}

export interface AreaDbConnection {
  /** 方言标识：`postgres` 用 `$1..$n`，`sqljs` 用 `?`。 */
  readonly dialect: string
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<AreaDbQueryResult<R>>
  transaction<T>(fn: (session: AreaDbSession) => Promise<T>): Promise<T>
}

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
