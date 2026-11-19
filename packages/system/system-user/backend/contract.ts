/**
 * 菜单目录同步的协议契约。
 *
 * 字段名与前端 `virtual:page-catalog` 生成的对象**逐字一致**，也和 Kotlin
 * `site.addzero.biz.system.user.menu.MenuCatalog` 一致。三处同名不是巧合：
 * 前端把构建产物直接 POST 上来，任何一处改名都会让字段静默变成 `null`。
 */

/** 一条菜单/目录/按钮声明。 */
export interface MenuDeclaration {
  readonly metaId: string
  readonly packageName: string
  readonly name: string
  readonly component: string
  readonly componentName: string
  readonly path: string
  readonly parentMetaId: string | null
  readonly icon: string
  readonly sort: number
  readonly type: number
  readonly visible: boolean
  readonly status: number
  readonly keepAlive: boolean
  readonly alwaysShow: boolean
  readonly permission: string
}

/** 宿主后端消费的完整载荷。扩展数据（`metadata`）不进入这个对象。 */
export interface MenuCatalog {
  readonly schemaVersion: number
  readonly application: string
  readonly packages: readonly string[]
  readonly menus: readonly MenuDeclaration[]
}

/**
 * 一道菜单行的当前取值。键与 Kotlin `SystemMenu.values()` 的 `linkedMapOf` 逐字对齐。
 *
 * 为什么是 `Map<string,string>` 而不是结构化类型：人工覆盖要能表达「某个字段被改过」，
 * 而不同版本会加字段。字符串映射让「旧版本遗留的未知键」原样保留下来，
 * 换成结构化类型就只能丢弃或报错，两者都会吃掉用户已经做过的人工编辑。
 */
export type MenuValues = Readonly<Record<string, string>>

/** `system_menu` 的一行（只含同步需要的列）。 */
export interface MenuRow {
  readonly id: number
  readonly name: string
  readonly permission: string | null
  readonly type: number
  readonly sort: number
  readonly parentId: number | null
  readonly path: string | null
  readonly icon: string | null
  readonly component: string | null
  readonly componentName: string | null
  readonly status: number
  readonly visible: boolean | null
  readonly keepAlive: boolean | null
  readonly alwaysShow: boolean | null
}

/** `system_menu_metadata` 的一行。 */
export interface MenuMetadataRow {
  /** `<application>:<metaId>`。 */
  readonly id: string
  readonly application: string
  readonly menuId: number
  readonly defaults: string
  readonly overrides: string
  readonly applied: string
  readonly active: boolean
}

/**
 * 同步所需的数据库能力。
 *
 * 与 `system-area` 同一手法：结构类型，不 import ORM。菜单同步要用到事务内的
 * 语句级操作（`INSERT ... SELECT`、`DELETE ... WHERE`），所以直接把 `query` 暴露出来，
 * 而不是在这里为每条 SQL 造一个方法 —— 那样类会变成 SQL 目录的镜像。
 */
export interface MenuCatalogDbQueryResult<R extends object = Record<string, unknown>> {
  readonly rows: R[]
  readonly affected: number
}

export interface MenuCatalogDbSession {
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<MenuCatalogDbQueryResult<R>>
}

export interface MenuCatalogDbConnection extends MenuCatalogDbSession {
  /** `postgres` 用 `$1..$n`，`sqljs` 用 `?`。 */
  readonly dialect: string
  transaction<T>(fn: (session: MenuCatalogDbSession) => Promise<T>): Promise<T>
}

/** 菜单目录同步能力。宿主与 REST/tRPC 只依赖这三个语义。 */
export interface MenuCatalogApi {
  /** 物化声明，返回本次声明的条目数（含按钮）。 */
  synchronize(catalog: MenuCatalog): Promise<number>
  /** 某个菜单是否由目录接管理（有默认值记录）。 */
  hasDefaults(menuId: number): Promise<boolean>
  /** 清除人工覆盖、回到源码默认值；没有元数据记录时返回 `false`。 */
  reset(menuId: number): Promise<boolean>
}
