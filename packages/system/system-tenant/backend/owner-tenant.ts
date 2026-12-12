/**
 * 宿主租户（实例级配置的归属租户）的解析规则。
 *
 * ## 为什么这件事不能靠一个写死的常量
 *
 * `DEFAULT_TENANT_ID` 原先写成 `.default(2002)`。2002 是 PostgreSQL 这套库的租户号，
 * 而单机版（SQLite）的初始化库是 `system_tenant.id = 1`、管理员 `admin.tenant_id = 1`
 * （`migrations/platform/sqlite/system/tenant/V20260926_120001__default_tenant.sql`）。
 * 于是单机包拿到一个「本机根本不存在」的宿主租户，症状是**登录能用、改库只读**：
 * `admin` 进得去，但 `/system/database-connection` 恒 403（`ownerTenant` 对不上），
 * 端点本身却是好的 —— 没有任何用例会红，配置看着也没写错。
 *
 * 同一份代码要同时服务两种部署（PG 多租户 / SQLite 单租户），所以租户号必须是
 * **数据**而不是**常量**：谁的库里有管理员账号，宿主租户就是谁的。
 *
 * ## 三种来源，优先级从高到低
 *
 * 1. `.env` / 部署注入显式给了 `DEFAULT_TENANT_ID` —— 运维要指定就是指定，不再猜；
 * 2. 业务库里管理员账号（`adminUsername`，宿主按 `ADMIN_USERNAME` 注入）的
 *    `tenant_id` —— 这是「这台机器属于哪个租户」的既有事实；
 * 3. `system_tenant` 里编号最小的那一行 —— 空库/刚迁移完、管理员还没建出来的形态。
 *
 * 三条都不成立时**抛错**，不回落成某个具体数字：回落等于把「配置缺失」变成
 * 「写进别人的库」，而那种事只会在数据串了以后才发现。
 *
 * ## 为什么在 `system-tenant`，而不是宿主
 *
 * 它读的两张表（`system_users` / `system_tenant`）都归系统管理域，规则本身
 * （管理员优先、再退到最小租户号）也是租户领域的知识。宿主只该知道
 * 「启动时解析一次、把结果绑成端口」，不该替功能包写这条查询。搬到本包之后
 * 读侧走 `db.queries()`，与租户读侧的投影/编号文本化口径同源（`bigint` 由描述符
 * 自动 `cast(… as text)`，不经过 JS `number`）。
 *
 * ## 没有 `TenantRepository`
 *
 * 与读侧同一条理由：只有两条等值/排序读、没有第二个实现也没有独立事务边界。
 * `OwnerTenantDbConnection` 收窄成 `Pick<Db, 'queries'>`，签名上出现
 * `writes()` / `transaction()` 就等于给下一次「顺手改租户」留了口子。
 */
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'

/** 模型名（`db.queries()` 的口径，不是表名）。 */
const USER_MODEL = 'SystemUser'
const TENANT_MODEL = 'SystemTenant'

/** 本服务需要的连接表面：只有谓词读端口。 */
export type OwnerTenantDbConnection = Pick<Db, 'queries'>

/** 管理员行只取一列；`bigint` 列由描述符 `cast(… as text)`。 */
interface UserTenantRow {
  readonly tenantId?: unknown
}

/** `system_tenant` 只取一列。 */
interface TenantIdRow {
  readonly id?: unknown
}

/** 解析宿主租户的输入。 */
export interface OwnerTenantQuery {
  /** `.env` 里显式配的 `DEFAULT_TENANT_ID`；没配就是 `undefined`。 */
  readonly explicit: string | undefined
  /**
   * 管理员登录名（宿主按 `ADMIN_USERNAME` 注入，缺省 `admin`）。
   *
   * 不在这里 import `system-auth` 的 token：本包不该为了一个字符串把认证包
   * 拖进依赖图（`system-auth` 已经有自己的反向依赖）。这个名字是**部署事实**，
   * 与 `.env` 的读取点一起属于宿主。
   */
  readonly adminUsername: string
}

/**
 * 解析宿主租户。
 *
 * @throws 三条来源都不成立时抛出，文案指向「该配哪一个」而不是「哪里没找到」。
 */
/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const OWNER_TENANT_SERVICE: ServiceToken<OwnerTenantService> =
  Symbol.for('zjarlin.system-tenant.owner-tenant') as ServiceToken<OwnerTenantService>

@Single(OWNER_TENANT_SERVICE)
export class OwnerTenantService {
  constructor(@inject(GRM_DB) private readonly db: OwnerTenantDbConnection) {}

  async resolve(query: OwnerTenantQuery): Promise<string> {
    if (query.explicit !== undefined) return query.explicit

    const account = await this.db
      .queries<UserTenantRow>(USER_MODEL, ['tenantId'])
      .list({ filters: [{ kind: 'equals', property: 'username', value: query.adminUsername }] })

    const fromAccount = positiveDecimalTextOf(account[0]?.tenantId)
    if (fromAccount !== null) return fromAccount

    // `SystemTenant` 没有 `tenant_id` 列（见 `entities.ts` 文件头），所以这条读
    // 不会被租户条件过滤；`order by id` 取首行就是「编号最小的租户」。
    const tenants = await this.db
      .queries<TenantIdRow>(TENANT_MODEL, ['id'])
      .list({ orders: [{ property: 'id', direction: 'asc' }] })

    const fromTenant = positiveDecimalTextOf(tenants[0]?.id)
    if (fromTenant !== null) return fromTenant

    throw new Error(
      '解析不出宿主租户：库里既没有管理员账号，也没有 system_tenant 行。'
      + '请在 .env 里显式配置 DEFAULT_TENANT_ID，或先完成初始化迁移。',
    )
  }
}

/**
 * 库返回值 → **正十进制文本**。
 *
 * 两种方言的编号类型不同（sql.js 给 number、PostgreSQL 的 `bigint` 经 `pg` 给
 * 字符串）。租户号不能经过 `Number()`：19 位值会落到相邻整数上，而它随后要参与
 * 授权比较并进入 JWT。SQLite 返回安全整数时 `String()` 是精确的；超出安全范围、
 * 非十进制或非正值一律拒绝。
 *
 * `db.queries()` 对 `bigint` 列已经 `cast(… as text)`（见 `tgm-ext` 的 `text.ts`），
 * 所以正常情况下拿到的是字符串；这里仍保留 `bigint` / `number` 两支，是为了
 * 让「测试夹具直接给值」与「描述符漏了 bigint」这两种形态都不会静默舍入。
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
