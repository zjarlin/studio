import type { Db } from '@zjarlin/grm-db/backend'
import type { ConnectionInput, ConnectionSettings, ConnectionView } from '../../shared/index.ts'

/**
 * 本包需要的 ts-grm（`@zjarlin/grm-db`）读面。
 *
 * 收窄成 `Pick` 而不是收整个 `Db`：`writes()` / `registerModels()` / `useDriver()`
 * 出现在签名上就会有人「顺手」在连接设置里再建一个模型或换一次驱动。名单是
 * **枚举**的，`Db` 上多一个入口时这里不会自动获得它。
 *
 * | 成员 | 用在 |
 * | --- | --- |
 * | `queries` | 有模型的两张表（`system_users` / `system_role`）：按主键等值读、按 `oneOf` 批量读 |
 * | `selects` | 复合主键边表 `system_user_role`（建不出 ts-grm 模型，见装配层 `EXPECTED_UNREGISTERED`） |
 */
export type ConnectionSettingsDb = Pick<Db, 'queries' | 'selects'>

/**
 * 复核「这个账号现在还能不能改实例配置」所需的最小事实。
 *
 * 与 `AuthUser` 的区别是刻意的：这里只要三列，`AuthUser` 是认证聚合的读模型
 * （菜单树、权限码、岗位都算完了）。用它做复核会为了一个角色码读五张表，
 * 而这条复核每次打开数据库设置页都会跑。
 */
export interface DatabaseConnectionAccount {
  /** 十进制文本：租户号在 PostgreSQL 上是 `bigint`，不允许经过 `Number()` 舍入。 */
  readonly tenantId: string
  readonly status: number
  readonly roles: readonly string[]
}

/**
 * 三条端点的**服务契约**。
 *
 * Controller 的构造参数类型写它、token 写实现类（`ConnectionSettingsService`）——
 * 与 `system-area` 的 `AreaApi`、`system-post` 的 `PostReadService` 同一处置：
 * 容器给真实实现，用例可以传桩，不必为绕过私有字段写 `as unknown as`。
 *
 * `available` 必须在契约上：它表达「这个宿主有没有可改的部署连接」。
 * 浏览器形态与契约夹具不绑 {@link DatabaseDeployment}，于是 Controller 的
 * `routeApp` 为 `undefined`、`routeAppsOf` 跳过 —— 那三条路径保持 404，
 * 而不是变成「注册了但对谁都 500」。
 */
export interface DatabaseConnectionApi {
  /** 宿主绑了部署端口（覆盖文件 + 部署视图 + 启动连接 + 连通性自检）时为 `true`。 */
  readonly available: boolean
  /** 当前连接、下次启动生效的连接与是否需要重启。 */
  state(): Promise<ConnectionSettings>
  /** 检查并保存为**下次启动**生效的连接；不切换正在服务请求的连接池，也不执行迁移。 */
  save(input: ConnectionInput): Promise<void>
  /** 撤销覆盖，回到部署时的连接。 */
  reset(): Promise<void>
  /**
   * 三道权限闸门；不通过时抛 `authentication` / `authorization`。
   *
   * **不接收 `HttpContext` 形参**：身份来自本次调用的流程上下文
   * （`currentHttpContext()`，由路由分发入口建帧）。这是本仓「服务层不再把
   * 登录态一路当形参传下去」的第一个示范 ——
   * 以前是 `handler → authorize(context)`，每一层都得转手一次，
   * 而漏传的形态是「静默拿到空主体」，也就是「鉴权看起来在那儿，其实没生效」。
   *
   * 不在任何调用里时（定时任务、启动期）它同样会抛 401：那种调用本来就没有
   * 登录态，给它一个「匿名上下文」会让越权变成合法。
   */
  authorize(): Promise<void>
}

/**
 * 宿主**部署事实**的端口（可选）。
 *
 * 这四项同生同死：都由服务端入口从 `RuntimeConfig` 与环境算出来，浏览器形态与
 * 契约夹具一个都给不了（覆盖文件要 `node:fs`、连通性自检要 `pg` / `sql.js`）。
 * 所以它是一个对象而不是四个 token —— 拆开只会让「绑了两个、漏了第三个」
 * 成为可能，而漏掉的那条会从匿名 401 变成 500。
 */
export interface DatabaseDeployment {
  /** 覆盖文件的绝对路径（`:memory:` 形态也走它，写不进去就报错）。 */
  readonly file: string
  /** 宿主租户的十进制文本；只有它自己的超级管理员可以改实例级配置。 */
  readonly ownerTenant: string
  /** 部署配置描述（没有覆盖时页面显示的「当前连接」）。 */
  readonly view: ConnectionView
  /** 启动时读到的覆盖（`null` = 用部署配置）。 */
  readonly startup: ConnectionInput | null
  /** 用真实驱动打开候选连接跑一条只读语句；失败抛错（凭据不回显）。 */
  verify(input: ConnectionInput): Promise<void>
}

/** 供宿主构造部署端口时复用。 */
export type { ConnectionInput, ConnectionSettings, ConnectionView }
