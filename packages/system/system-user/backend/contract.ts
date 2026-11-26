/**
 * 菜单目录同步的协议契约。
 *
 * 字段名与前端 `virtual:page-catalog` 生成的对象**逐字一致**，也和 Kotlin
 * `site.addzero.biz.system.user.menu.MenuCatalog` 一致。三处同名不是巧合：
 * 前端把构建产物直接 POST 上来，任何一处改名都会让字段静默变成 `null`。
 */

import type { Db, OrmSession } from '@zjarlin/grm-db/backend'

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
 * 本包需要的数据库能力：**直接指向 ts-grm 的 `Db`**，用 `Pick` 收窄。
 *
 * ## 为什么是 `Pick<Db, …>` 而不是完整 `Db`
 *
 * `registerModels()` / `useDriver()` / `writes()` 出现在签名上就会有人「顺手」在
 * 菜单模块里再建一个模型或换一次驱动。名单是**枚举**的，所以 `Db` 上多一个入口时
 * 这里不会自动获得它 —— 想用新的那把刀必须先改这一份清单，那一步会强迫读一遍
 * 各成员的用途。
 *
 * ## 每一项对应一处真实调用（不是预留）
 *
 * | 成员 | 用在 |
 * | --- | --- |
 * | `queries` / `queriesIn` | 有模型的表（菜单 / 部门 / 角色 / 字典 / 元数据） |
 * | `selects` / `selectsIn` | 五张**复合主键**边表（`role_menu_mapping` / `system_user_role` / `system_user_dept` / `system_user_post` / `system_user_preference`），它们建不出 ts-grm 模型 |
 * | `inserts` / `insertsIn` | 边表成批插入（`roles:[…]` / `menus:[…]` 的授权对） |
 * | `upserts` / `upsertsIn` | `system_user_preference`（有就覆盖）与 `system_menu_metadata`（按 `menu_id` 唯一键覆盖） |
 * | `updates` / `updatesIn` | 按主键改几列（`change-parent` / `move` 的重排、覆盖捕获回写） |
 * | `deletes` / `deletesIn` | 边表按属主批量清（删角色要清两张边表） |
 * | `transaction` | 五条写端点与目录同步的原子边界 |
 * | `connection` | 取方言（`supportsRowLock` / `JSON` 判据渲染）与命名策略 |
 * | `client` | `recordMenuOverrides()` 走池上 `saveNamed()` 时构造读写执行面（`SaveDbPort` 要求）；覆盖捕获刻意**不**与所属写共事务，见 `menu-overrides.ts` |
 * | `modelNamed` | `saveModelOnSession()` 要模型对象，不要模型名（主行写入） |
 *
 * `query`（池上裸 SQL）**不在**名单里：它曾是「读侧永远手写 SQL」的入口，
 * 也是本轮要消掉的那一半。目录同步里确实有一类「跨行复制」语义
 * （`INSERT … SELECT … WHERE NOT EXISTS`），但那条现在用 `selects` + `inserts`
 * 两步表达（多一次往返，换掉一条没有任何类型检查的拼接 SQL）。
 */
export type MenuCatalogDbQueryResult<R extends object = Record<string, unknown>> = {
  readonly rows: R[]
  readonly rowCount: number
}

export type MenuCatalogDbSession = OrmSession

export type MenuCatalogDbConnection = Pick<
  Db,
  | 'queries'
  | 'queriesIn'
  | 'selects'
  | 'selectsIn'
  | 'inserts'
  | 'insertsIn'
  | 'upserts'
  | 'upsertsIn'
  | 'updates'
  | 'updatesIn'
  | 'deletes'
  | 'deletesIn'
  | 'transaction'
  | 'connection'
  | 'client'
  | 'modelNamed'
>

/** 菜单目录同步能力。宿主与路由端点只依赖这三个语义。 */
export interface MenuCatalogApi {
  /** 物化声明，返回本次声明的条目数（含按钮）。 */
  synchronize(catalog: MenuCatalog): Promise<number>
  /** 某个菜单是否由目录接管理（有默认值记录）。 */
  hasDefaults(menuId: number): Promise<boolean>
  /** 清除人工覆盖、回到源码默认值；没有元数据记录时返回 `false`。 */
  reset(menuId: number): Promise<boolean>
}
