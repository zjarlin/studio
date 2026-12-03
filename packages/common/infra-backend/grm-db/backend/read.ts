import type { SqlClient } from '@ts-grm/core'
import type { Db } from './index.ts'
import type { OrmSession } from './contract.ts'
import { nullsPlacementOf } from './order.ts'

/**
 * 读侧端口。
 *
 * ## 为什么读侧不自己拼 SQL
 *
 * 上游 `SqlClient.save()` 是 `UnsupportedOperation`（见 `write.ts`），但读侧是**完整**的：
 * 已在真 PostgreSQL 上实测 `findMany` / `findOneOrNull` / `findPage` / `findRange` 四条都正确
 * （`read_probe` 三行，等值 criteria `{ age: 10 }` 命中一行，`findPage` 回
 * `{ totalRowCount, totalPageCount, pageNo, isFirstPage, isLastPage, rows }`）。
 *
 * 所以读侧不该再退回到手写 SQL —— 那等于把 ts-grm 的方言差异（`ILIKE`、`LIMIT` 的
 * 绑定类型、`COUNT` 的写法）自己再实现一遍，而这是本轮换 ORM 的**唯一理由**。
 *
 * ## 为什么必须带 `view`
 *
 * `dto.view(model, c => [c.id, c.code])` 是**投影声明**：它决定 SELECT 出哪几列，
 * 也决定返回值的类型。ts-grm 的 `findMany(view, …)` 收的是 view 而不是 model，
 * 所以「读了哪几列」在调用点上是显式的。把 model 直接交给 `find*` 会退化成
 * 全列读取 —— 而 `system_user.password` 这类列全列读取是安全事故，不是性能问题。
 */

/** 一个已声明视图上的读能力。 */
export interface ReadPort<View> {
  /** 一条不设条件的全量读（保留 ts-grm 的顺序语义：无 ORDER BY 时顺序不确定）。 */
  all(): Promise<View[]>
  /** 等值条件读；条件里写**模型属性名**。 */
  where(criteria: ReadCriteria): Promise<View[]>
  /** 取第一条命中的行；没有回 `null`（不是抛错 —— 调用方要把「查不到」和「查询失败」分开）。 */
  first(criteria: ReadCriteria): Promise<View | null>
  /**
   * 命中条件的**总行数**（不含 `LIMIT` / `OFFSET`）。
   *
   * 走 `findPage({ pageSize: 1 })` 的 `totalRowCount`，不自己发 `COUNT(*)`：
   * `findPage` 的计数与它自己的列表用的是同一个 `criteria`，两处各拼一遍 SQL
   * 就回到了「`COUNT(*)` 与列表用了不同 WHERE、`total` 与 `list.length` 对不上」
   * 那个老缺陷（迁移前 TypeORM 那一层踩过）。
   *
   * 代价是这一次往返会多取一行数据 —— 分页时本来就要查 `totalRowCount`，
   * 所以「多取一行」只在「只要总数」的调用点出现。
   */
  count(criteria?: ReadCriteria): Promise<number>
  /**
   * 分页读。
   *
   * `-1`、`0`、`2147483647` 都按「不限量」处理 —— 与 Jimmer `fetchPage` 的判据
   * 逐字对齐（`limit <= 0` 就跳过 LIMIT）。这不是冗余：前端 `el-pagination`
   * 在 `total` 很大时会送 `2147483647`，当成真的页大小会得到一整张表。
   */
  page(options: ReadPageOptions): Promise<ReadPage<View>>
  /** `limit` / `offset` / 排序直给。 */
  range(options: ReadRangeOptions): Promise<View[]>
}

/** 等值条件。`undefined` 的键整条跳过（与 `ConditionBuilder.equals` 同一语义）。 */
export type ReadCriteria = Readonly<Record<string, unknown>>

export interface ReadPageOptions {
  readonly pageNo?: number
  readonly pageSize: number
  readonly criteria?: ReadCriteria
  /**
   * 排序。写**模型属性名** + 方向。
   *
   * 必须支持：`/system/post/page` 的排序是 `id DESC`，而「不限量」那三支会绕开
   * `findPage` 直接全量读 —— 那条路径上不传 `order` 就退回数据库物理顺序，
   * 于是同一个 `pageSize` 在 `-1` 与 `10` 上给出相反的次序。
   */
  readonly order?: readonly ReadOrder[]
}

export interface ReadRangeOptions {
  readonly limit: number
  readonly offset?: number
  readonly criteria?: ReadCriteria
  /**
   * 排序。写**模型属性名** + 方向。
   *
   * 不给时按数据库返回顺序（PG 上是物理顺序、sql.js 上是插入顺序）—— 两者不同，
   * 所以凡是协议要求稳定顺序的读都必须给 `order`。
   */
  readonly order?: readonly ReadOrder[]
}

export interface ReadOrder {
  readonly property: string
  readonly direction: 'asc' | 'desc'
}

/** 一页结果。字段名与 ts-grm 的 `Page<T>` 逐字一致，调用方不必再映射一次。 */
export interface ReadPage<View> {
  readonly rows: View[]
  readonly totalRowCount: number
  readonly totalPageCount: number
  readonly pageNo: number
  readonly isFirstPage: boolean
  readonly isLastPage: boolean
}

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」。 */
const NO_LIMIT = 2147483647

/** 「不限量」的页大小，逐字对齐 Jimmer `fetchPage`。 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

/** 脏键守卫：`{ a: undefined }` 与「没有 a 这条条件」必须同义。 */
function definedOnly(criteria: ReadCriteria | undefined): ReadCriteria | undefined {
  if (criteria === undefined) return undefined
  const entries = Object.entries(criteria).filter(([, value]) => value !== undefined)
  if (entries.length === 0) return undefined
  return Object.fromEntries(entries)
}

/**
 * 擦掉泛型的 `SqlClient` 读面。
 *
 * ## 为什么必须要这一步
 *
 * `SqlClient.findMany<V extends View<any, any>>(view: V, options: FindManyOptions<__ModelOf<V>>)`
 * 把「选项」和「视图」绑在同一个泛型上：`criteria` 的键必须是那个模型的属性名。
 * 本端口持有的是**运行期视图值** + 对外的 `View` 类型参数，两者在类型系统里
 * 没有联系，直接调用会得到一串
 *
 * ```
 * TS2379: Type 'Record<string, unknown>' is not assignable to type 'never'
 * ```
 *
 * （实测 4 条，因为 `__ModelOf<never>` 塌成 `never`）。
 *
 * 把它擦成结构化接口而不是到处 `as never`：`as never` 会让**真正的参数写错**
 * 也静默通过，而这里保留了「方法名 + 参数形状」，只是把模型的泛型挪到调用点上
 * 由 {@link ReadPort} 的 `View` 负责。代价是「列名拼错」不会在这里报错 ——
 * 由上层 Service 的 `View` 接口（`PostView` 那种）守住，那是更靠近协议的一层。
 */
interface ErasedReadClient {
  findMany(view: unknown, options: ReadQueryOptions): Promise<unknown[]>
  /**
   * **注意参数形状与 `findMany` 不同**：`findOne*` 的第二个参数就是 criteria 本身
   * （`findOneOrNull<V>(view: V, criteria: Criteria<__ModelOf<V>>)`），
   * 不是 `{ criteria }`。
   *
   * 实测症状：按照 `findMany` 的形状传 `{ criteria: { code: 'test' } }` 会抛
   *
   * ```
   * STATE_ERROR: Illegal criteria, there is no property "criteria" under the entity "SystemPostProbe"
   * ```
   *
   * —— ts-grm 把整个选项对象当成 criteria 逐键翻译，于是 `criteria` 这个键变成了
   * 「模型上没有的属性」。这条差异在类型层被 `as never` 挡住过，所以必须写在注释里。
   */
  findOneOrNull(view: unknown, criteria: ReadCriteria): Promise<unknown>
  findPage(view: unknown, options: ReadQueryOptions & { readonly pageSize: number; readonly pageNo?: number }): Promise<unknown>
  findRange(view: unknown, options: ReadQueryOptions & { readonly limit: number; readonly offset?: number }): Promise<unknown[]>
}

interface ReadQueryOptions {
  readonly criteria?: ReadCriteria
  readonly orders?: readonly ReadModelOrder[]
}

/**
 * 一条排序的落库形状。
 *
 * ts-grm 的 `ModelOrder<TModel>` 是
 * `__OrderedKeys<TModel> | { path; desc?; nulls? }` —— 要么一个属性名字符串，
 * 要么 `{ path, desc }`。**不是** `{ [prop]: { direction } }` 那种对象映射。
 *
 * 实测症状（第一版按对象映射写）：
 *
 * ```
 * ARGUMENT_ERROR: There is no property "undefined" in the entity "SystemPostProbe"
 * ```
 *
 * 因为 `toEntityPropOrders` 对非字符串项取 `ord.path`，拿到 `undefined` 就去查属性表。
 */
interface ReadModelOrder {
  readonly path: string
  readonly desc?: boolean
  /**
   * `NULL` 排哪一端（`'FIRST'` / `'LAST'`）。
   *
   * **必须显式给**，理由见 `order.ts`：PG 与 SQLite 的默认方向相反，不给的话
   * 同一个 `order` 声明在两个交付方言上排出的行序不同。
   */
  readonly nulls: 'FIRST' | 'LAST'
}

/** 把端口的排序声明翻成 ts-grm 的 `ModelOrder`。空数组回 `undefined`（不挂 ORDER BY）。 */
function ordersOf(order: readonly ReadOrder[] | undefined): readonly ReadModelOrder[] | undefined {
  if (order === undefined || order.length === 0) return undefined
  return order.map((item) => ({
    path: item.property,
    desc: item.direction === 'desc',
    nulls: nullsPlacementOf(item.direction),
  }))
}

/** 组 `find*` 的选项：只放真正有值的键（`exactOptionalPropertyTypes` 下这也更省心）。 */
function optionsOf(criteria: ReadCriteria | undefined, order?: readonly ReadOrder[]): ReadQueryOptions {
  const filtered = definedOnly(criteria)
  const orders = ordersOf(order)
  return {
    ...(filtered === undefined ? {} : { criteria: filtered }),
    ...(orders === undefined ? {} : { orders }),
  }
}

/**
 * 造一个读端口。
 *
 * `clientOf` 是**函数**而不是缓存的 `SqlClient`：模型集合热插拔后客户端会换一代
 * （`Db.client()` 负责重建），端口必须每次取最新的，否则插件卸载/重装之后
 * 这个端口会一直指向旧快照，症状是「新注册的模型查不到」。
 */
export function createReadPort<View>(db: Db, driver: string | undefined, view: View): ReadPort<View> {
  return portOf(() => db.client(driver) as unknown as ErasedReadClient, view)
}

/** 事务会话上的同一个读端口（能看到未提交的写，因为 `session.sql` 钉在同一条连接上）。 */
export function readPortOfSession<View>(session: OrmSession, view: View): ReadPort<View> {
  return portOf(() => session.sql as unknown as ErasedReadClient, view)
}

function portOf<View>(clientOf: () => ErasedReadClient, view: View): ReadPort<View> {
  const viewOf = (): unknown => view

  const findMany = async (criteria: ReadCriteria | undefined): Promise<View[]> =>
    (await clientOf().findMany(viewOf(), optionsOf(criteria))) as View[]

  return {
    all: () => findMany(undefined),

    where: (criteria) => findMany(criteria),

    /**
     * `first` 统一走 `findRange({ limit: 1 })` 而不是 `findOneOrNull`。
     *
     * 两个理由：`findOneOrNull` 没有 `orders` 参数（要「最大 id 的那一行」就表达不出来），
     * 而且它在空 criteria 上的行为与 `findMany` 不同源。全部走 `findRange` 之后，
     * 「第一条」就是「按给定顺序取一行」，同一份代码覆盖有排序和无排序两种情形。
     */
    async count(criteria) {
      const result = await clientOf().findPage(viewOf(), {
        ...optionsOf(criteria),
        pageSize: 1,
        pageNo: 1,
      })
      return (result as ReadPage<View>).totalRowCount
    },

    async first(criteria) {
      const rows = (await clientOf().findRange(viewOf(), {
        ...optionsOf(criteria),
        limit: 1,
      })) as View[]
      return rows[0] ?? null
    },

    async page(options) {
      // 「不限量」不交给 `findPage`：`pageSize: 0` 在它那里是「一页 0 行」，
      // 而协议语义是「不要 LIMIT」。这里折算成一次全量读再包成单页，
      // 于是三种写法（-1 / 0 / 2147483647）在两种方言上给出同一份结果。
      if (UNLIMITED_PAGE_SIZES.has(options.pageSize)) {
        // 排序走 `findRange` 而不是 `findMany`：后者没有 `orders` 参数，于是
        // 「不限量」这一支会退回物理顺序，与同一端点的限量分支给出相反次序。
        //
        // `limit` 用 {@link NO_LIMIT} 而不是 `Number.MAX_SAFE_INTEGER`：后者在
        // sql.js 上是 `LIMIT 9007199254740991`，虽然能跑，但它与「不限量」的
        // 语义（`2147483647` = `Int.MAX_VALUE`）不是同一个数 —— 两处各写一个
        // 大数字，将来「不限量」的判据改了就只有一处跟着改。
        const rows = options.order === undefined
          ? await findMany(options.criteria)
          : (await clientOf().findRange(viewOf(), {
            ...optionsOf(options.criteria, options.order),
            limit: NO_LIMIT,
          })) as View[]
        return {
          rows,
          totalRowCount: rows.length,
          totalPageCount: rows.length === 0 ? 0 : 1,
          pageNo: 1,
          isFirstPage: true,
          isLastPage: true,
        }
      }
      const result = await clientOf().findPage(viewOf(), {
        ...optionsOf(options.criteria, options.order),
        pageSize: options.pageSize,
        pageNo: options.pageNo ?? 1,
      })
      return result as ReadPage<View>
    },

    range: async (options) =>
      (await clientOf().findRange(viewOf(), {
        ...optionsOf(options.criteria, options.order),
        limit: options.limit,
        ...(options.offset === undefined ? {} : { offset: options.offset }),
      })) as View[],
  }
}
