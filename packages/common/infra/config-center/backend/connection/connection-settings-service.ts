import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { inject, getServiceOptional, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { currentHttpContext, currentVisitTenantId } from '@zjarlin/platform-http/backend'
import type { ConnectionInput, ConnectionSettings } from '../../shared/index.ts'
import {
  type ConnectionSettingsDb,
  type DatabaseConnectionApi,
  type DatabaseDeployment,
} from './connection-model.ts'
import { DATABASE_DEPLOYMENT, readOverride } from './deployment.ts'
import { describeConnection, parseConnection } from './connection-policy.ts'

/**
 * `readOverride` 的实现在 `../deployment.ts`（它读的是「部署事实」），但**从本入口
 * 再导出一次**：`package.json` 把 `./backend` 指到本文件，调用方（服务端入口与
 * 用例）一直按 `@zjarlin/config-center/backend/connection` 取它。
 * 少这一行，那些 import 会得到 TS2459「declares locally, but is not exported」，
 * 而落点在调用方，看着像调用方写错了路径。
 */
export { readOverride } from './deployment.ts'

/** `system_users` 的模型名（`db.queries()` 的口径，不是表名）。 */
const USER_MODEL = 'SystemUser'
const USER_ROLE_MODEL = 'SystemUserRole'
const ROLE_MODEL = 'SystemRole'
const SUPER_ADMIN_ROLE = 'super_admin'

const USER_PROPERTIES: readonly string[] = ['tenantId', 'status']
const ROLE_PROPERTIES: readonly string[] = ['id', 'code']

/**
 * 主数据库连接的领域服务。
 *
 * ## 依赖只有两条，且都由容器给
 *
 * | token | 用途 | 谁绑 | 读取时机 |
 * | --- | --- | --- | --- |
 * | `GRM_DB` | 复核「账号现在还能不能改实例配置」（`system_users` + `system_user_role` + `system_role`） | 装配层，每个形态都有 | 构造期 `@inject` |
 * | `DATABASE_DEPLOYMENT` | 覆盖文件、部署视图、启动连接、连通性自检 | **只有**服务端入口 | **调用期** `getServiceOptional()` |
 *
 * 第二条是「宿主可选端口」，缺了它本服务照样构造成功，只是 {@link available} 为
 * `false`、Controller 交出 `routeApp: undefined`，那三条路径保持 404。第 ① 条不许
 * 写成可选 —— 缺 `GRM_DB` 是装配错误，应当响亮失败。
 *
 * ## 为什么第二条不做构造注入（这条很贵，别改回去）
 *
 * `cordis-ext` 的 `InversifyBackend` 在**每次 `bindInstance` 之后**都会
 * `publishDecoratedProviders()`，对每个已登记的 `@Single` provider 直接
 * `container.get(实现)`。于是「依赖刚满足」的那一刻实例就被造出来了，而且是**单例**，
 * 之后再绑什么都不再重算。
 *
 * 实测（本包 `tests/connection-settings.test.ts` 与一个最小复现）：
 *
 * ```
 * 先绑 GRM_DB 再绑 DATABASE_DEPLOYMENT → 构造参数 deployment = undefined（永久）
 * 先绑 DATABASE_DEPLOYMENT 再绑 GRM_DB → deployment 有值
 * ```
 *
 * 而本仓宿主的真实顺序是「`registerGrmModels()` 里绑 `GRM_DB` → 认证若干绑定 →
 * 最后才绑 `DATABASE_DEPLOYMENT`」，所以 `@optionalInject(DATABASE_DEPLOYMENT)`
 * 那种写法在**生产形态**上会让 `available` 永远是 `false`：端点静默 404，
 * 构建全绿、日志干净。`@optionalInject` 只解决「缺绑定不抛
 * `BINDING_NOT_FOUND`」，不解决「绑晚了看不见」。
 *
 * 因此这一条端口在**每次调用**时经 `getServiceOptional()` 现问容器 —— 它读的是
 * `InversifyBackend` 装进 `activeResolver` 的那份实时绑定表，绑定顺序不再重要。
 * 同一份理由适用于任何「宿主可选端口 + 依赖里还有必选端口」的组合。
 *
 * ## 复核为什么不复用 `AuthRepository`
 *
 * `AuthRepository.findById()` 返回的是**认证聚合**（菜单树、权限码、岗位都算完了），
 * 为了一个角色码读五张表；而本包只想问「这个用户还在吗、还是超管吗」。走 `GRM_DB`
 * 只读三张表，也顺带让本包不依赖 `@zjarlin/system-auth`（那会把「谁能改数据库地址」
 * 的判据，绑到认证包下一次加方法时一起编译不过）。
 */
@Single()
export class ConnectionSettingsService implements DatabaseConnectionApi {
  /**
   * 宿主是否提供了可改的部署连接。
   *
   * 必须是 **getter**，不能是构造期算好的字段：端口可能在构造函数跑完之后才绑
   * （见类注释「为什么第二条不做构造注入」）。构造期固化会把它变成一次性的
   * 快照，而那份快照在真实宿主上恰好是「还没绑」。
   */
  get available(): boolean {
    return this.deploymentOrUndefined() !== undefined
  }

  constructor(@inject(GRM_DB) private readonly db: ConnectionSettingsDb) {}

  async state(): Promise<ConnectionSettings> {
    const deployment = this.requireDeployment()
    const saved = await readOverride(deployment.file)
    return {
      active: deployment.startup ? describeConnection(deployment.startup) : deployment.view,
      next: saved ? describeConnection(saved) : deployment.view,
      restartRequired: JSON.stringify(saved) !== JSON.stringify(deployment.startup),
      overridden: saved !== null,
    }
  }

  /**
   * 先检查再原子替换：只有通过连通性自检的完整配置才会成为「下次启动」。
   *
   * 写入用「同目录临时文件 + `rename`」而不是直接覆盖：直接写会让进程在写一半时
   * 留下一个半截 JSON，而那份文件是**下次启动**的唯一真相 —— 一个坏文件等于
   * 把「改数据库地址」变成「下次起不来」。
   */
  async save(input: ConnectionInput): Promise<void> {
    const deployment = this.requireDeployment()
    const value = parseConnection(input)
    await deployment.verify(value)
    await mkdir(dirname(deployment.file), { recursive: true, mode: 0o700 })
    const tmp = `${deployment.file}.${randomUUID()}.tmp`
    try {
      await writeFile(tmp, JSON.stringify(value), { mode: 0o600, flag: 'wx' })
      await rename(tmp, deployment.file)
    } finally {
      await rm(tmp, { force: true })
    }
  }

  async reset(): Promise<void> {
    await rm(this.requireDeployment().file, { force: true })
  }

  /**
   * 三道权限，缺一条都是真实发生过的越权。
   *
   * 1. 必须有主体（401）；
   * 2. 必须是**宿主租户**的 `super_admin`，且本次不是跨租户代访问（403）；
   * 3. **再查一次库**：角色被撤销、账号被禁用、或者切过租户之后，未过期的旧令牌
   *    不能继续改实例配置。这一条不在任何 `Guard` 里，丢了以后表现为
   *    「管理员被降级后，直到令牌过期前还能改数据库地址」。
   *
   * ## 身份从哪儿来：流程上下文，不是形参
   *
   * 以前签名是 `authorize(context: HttpContext)`，调用方是路由处理器，于是
   * 「谁在调」这件事要靠一层层手传 —— 本仓有 228 处 `context: HttpContext` 形参，
   * 其中绝大多数只是把它原样交给下一层。现在改成**现取**：
   *
   * ```ts
   * // 旧
   * .get('', ({ context }) => { await api.authorize(context); return api.state() })
   * // 新
   * .get('', () => { await api.authorize(); return api.state() })
   * ```
   *
   * 值仍然来自同一次请求（`Elysia 分发` 在分发前建帧），所以并发不串号；
   * 差别只在「不再需要调用方知道这件事」。定时任务 / 启动期 / 单测直接调它时
   * 没有流程上下文 → 401，与「无主体」同一句，不会把越权洗成合法。
   */
  async authorize(resource = '数据库连接'): Promise<void> {
    const deployment = this.requireDeployment()
    const context = currentHttpContext()
    if (context === undefined) throw platformError('authentication')
    const principal = context.principal
    if (principal === undefined || principal === null) throw platformError('authentication')
    const ownerTenant = deployment.ownerTenant
    if (!principal.roles.includes(SUPER_ADMIN_ROLE)
      || principal.tenantId !== ownerTenant
      || (currentVisitTenantId() ?? principal.tenantId) !== ownerTenant) {
      throw platformError('authorization', `只有宿主租户超级管理员可管理${resource}`)
    }
    const account = await this.accountOf(principal.userId)
    if (account === null
      || account.status !== 1
      || account.tenantId !== ownerTenant
      || !account.roles.includes(SUPER_ADMIN_ROLE)) {
      throw platformError('authorization', `当前账号无权管理${resource}`)
    }
  }

  /** 现问容器要部署端口；没绑就是 `undefined`（不是缓存、不是构造快照）。 */
  private deploymentOrUndefined(): DatabaseDeployment | undefined {
    return getServiceOptional(DATABASE_DEPLOYMENT)
  }

  /** 未绑定部署端口的形态不该走到这里；走到就是装配漏了绑定。 */
  private requireDeployment(): DatabaseDeployment {
    const deployment = this.deploymentOrUndefined()
    if (deployment === undefined) {
      throw new Error(
        '装配失败：数据库连接设置服务没有 DATABASE_DEPLOYMENT。'
        + '服务端入口请在 createApp 的 databaseDeployment 选项里传入覆盖文件与连通性自检；'
        + '不提供该功能的形态应当让 Controller 退出（routeApp: undefined），而不是走到这里。',
      )
    }
    return deployment
  }

  /** 账号当前有效性的最小读：一行用户 + 它的角色码。 */
  private async accountOf(userId: number): Promise<{ tenantId: string; status: number; roles: readonly string[] } | null> {
    // 编号以**字符串**绑定：`system_users.id` 是 `bigint`，传 JS `number` 在 sql.js 上
    // 会先舍入；协议层给的 `userId` 也是 19 位整数 `Number()` 回来的。
    const [row] = await this.db.queries<{ tenantId: unknown; status: unknown }>(USER_MODEL, USER_PROPERTIES).list({
      filters: [{ kind: 'equals', property: 'id', value: String(userId) }],
    })
    if (row === undefined) return null
    const tenantId = positiveDecimalTextOf(row.tenantId)
    if (tenantId === null) return null
    const roleIds = await this.roleIdsOf(userId)
    const roles = roleIds.length === 0
      ? []
      : await this.db.queries<{ code: string }>(ROLE_MODEL, ROLE_PROPERTIES).list({
        filters: [{ kind: 'oneOf', property: 'id', value: roleIds }],
      })
    return {
      tenantId,
      status: integerOf(row.status) ?? 0,
      roles: roles.map((role) => role.code),
    }
  }

  /**
   * 边表上的角色编号。
   *
   * 走 `selects()` 而不是 `queries()`：`system_user_role` 是复合主键，
   * ts-grm 的模型只收一个 `idKey`，这张表建不出模型（见装配层
   * `EXPECTED_UNREGISTERED`）。投影里 `bigint` 自动 cast 成精确文本，
   * 可以直接进下一轮 `oneOf`。
   */
  private async roleIdsOf(userId: number): Promise<string[]> {
    const rows = await this.db
      .selects<{ readonly roleId: unknown }>(USER_ROLE_MODEL, ['roleId'])
      .where({ userId: String(userId) })
    return [...new Set(rows.map((row) => String(row.roleId)))]
  }
}

/** 小整数列（例如 `status`）读回来是数字；非法值回 `null`。 */
function integerOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    const parsed = Number(value.trim())
    return Number.isSafeInteger(parsed) ? parsed : null
  }
  return null
}

/**
 * 租户号收敛为**正十进制文本**。
 *
 * PostgreSQL 的 `bigint` 经驱动读回来是字符串，19 位值一旦经过 `Number()` 就会
 * 落到相邻整数上；这里只识别十进制文本，不做数值换算。SQLite 若返回安全整数，
 * 再用 `String()` 转文本是精确的；超出安全范围或格式非法一律拒绝。
 */
function positiveDecimalTextOf(value: unknown): string | null {
  if (typeof value === 'bigint') return value > 0n ? value.toString() : null
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : null
  }
  if (typeof value !== 'string') return null
  const text = value.trim()
  return /^[1-9]\d*$/.test(text) ? text : null
}
