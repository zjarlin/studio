/**
 * 三个模块**写响应**的形状（Kotlin `generated/dto` 里的 `modifiedEntity` 视图）。
 *
 * 与读形状（`contract.ts` 的 `DictDataView` / `DictTypeView` / `ConfigView`）分开，
 * 因为它们是两份契约而不是一个东西的两种投影：
 *
 * | | 读（`get` / `page` / `simple-list`） | 写（`create` / `upsert`） |
 * | --- | --- | --- |
 * | 来源 | `responseFetcher`（`allScalarFields()` 或整行） | `modifiedEntity` = 草稿 ∪ 拦截器补的属性 |
 * | 审计键 | 没有 `updater` / `creator`（`MODEL:*` 的 `fetchPaths` 是空数组） | `updater` / `creator` 与 `updaterId` / `creatorId` **同时**出现 |
 * | 没提交的列 | 恒在（回读整行） | **键缺失**（不是 `null`） |
 *
 * ## 键序是照抄的，不是随机的
 *
 * 182 实测（`okm252`，JVM `:48096` / 库 `wt_foundation_probe`，探针 `g1.py`…`g6.py`）：
 *
 * ```
 * create dict-type  {"type":"g1","name":"G1","status":0}
 *   → id, createTime, updateTime, updater, creator, deleted, name, status, type, updaterId, creatorId
 * create config     {"category","key","name","value","visible"}          （不带 type）
 *   → …, category, key, name, type(=2), visible, value, …                （type 由 Impl 补进来后按契约序插在中间）
 * upsert dict-type 新建
 *   → …, updater, deleted, name, status, type, updaterId                 （**没有** creator / creatorId）
 * upsert dict-type 已有行
 *   → id, createTime(预取), updateTime, updater, name, status, type, updaterId
 * upsert dict-type 已有行 + {"deleted":1}
 *   → id, createTime, updateTime, updater, deleted(=1), name, status, type, updaterId
 * ```
 *
 * 三条结论：头部固定五键 → 标量按**契约属性顺序**（`deleted` 是第一个标量）→
 * `updaterId` / `creatorId` 永远在最后。`create` 里 `deleted` 恒为 `0`：列上
 * `@LogicalDeleted` 的拦截器在**校验之前**就把它按 0 填进草稿，提交 `{"deleted":1}`
 * 也会被覆盖（`g1.py` 第 C 组：提交 1，响应与库里都是 0）。
 *
 * 唯一的例外是**已有行的 `upsert`**：拦截器这次不重写草稿（它只在建新行时生效），
 * 于是 `{"deleted":1}` 会原样回显在响应里，而落库那一步仍按 0 写（`g8.py` 组 3：
 * 响应 `deleted: 1`、`select` 出来是 `0`）。视图与库在这一列上本来就不同步，照抄。
 *
 * ## 为什么除头部外全是可选
 *
 * 这个接口描述的是「`modifiedEntity` 能长什么样」，不是某一次调用的定值。
 * `id` / `createTime` / `updateTime` 恒在（`BaseCreateTimeDraftInterceptor` 一定会
 * 预取 id 与 createTime）；其余每个键只在「提交过 或 被拦截器写过」时才有。
 */
import type { FoundationWriteModelCode } from '../contract.ts'

/** 写响应头部的共同部分；键序就是这里的声明序。 */
interface WriteAuditHeader {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  /** `withWriteContext` 写的当前用户；无登录上下文时缺键（`updaterId` 同进同退）。 */
  readonly updater?: string
  /** `create` 恒在；`upsert` 只在新建或被提交时在。 */
  readonly creator?: string
  /** `updater` 的 id 视图；与 `updater` 同值同现。 */
  readonly updaterId?: string
  /**
   * `creator` 的 id 视图。
   *
   * 与 `creator` 不同：显式提交 `creatorId: null` 时**键在、值为 `null`**，而
   * `creator` 那个键整个消失（182 实测 `g5.py` 的 V 组）。所以它是
   * `string | null`，不是可选 `string`。
   */
  readonly creatorId?: string | null
}

/** `MODEL:dictType` 的写响应（标量按契约序）。 */
export interface DictTypeWriteView extends WriteAuditHeader {
  readonly deleted?: number
  readonly enumOutputMode?: string
  readonly enumOutputPackage?: string
  readonly enumTargetModule?: string
  readonly name?: string
  readonly ownerPackage?: string
  readonly remark?: string
  readonly status?: number
  readonly type?: string
}

/** `MODEL:dictData` 的写响应（标量按契约序）。 */
export interface DictDataWriteView extends WriteAuditHeader {
  readonly deleted?: number
  readonly colorType?: string
  readonly cssClass?: string
  readonly dictType?: string
  readonly label?: string
  readonly remark?: string
  readonly sort?: number
  readonly status?: number
  readonly value?: string
}

/** `MODEL:systemConfig` 的写响应（该模型没有 `deleted`）。 */
export interface ConfigWriteView extends WriteAuditHeader {
  readonly category?: string
  readonly key?: string
  readonly name?: string
  readonly remark?: string
  readonly type?: number
  readonly visible?: boolean
  readonly value?: string
}

/** 三个模块的写响应联合：路由层不关心是哪一个，服务层按 `model` 收窄。 */
export type FoundationWriteView = DictTypeWriteView | DictDataWriteView | ConfigWriteView

/** `model` → 它的写响应类型。`FoundationWriteApi` 用它在调用点收窄。 */
export interface WriteViewOf {
  readonly dictType: DictTypeWriteView
  readonly dictData: DictDataWriteView
  readonly systemConfig: ConfigWriteView
}

/** 只为让 `FoundationWriteModelCode` 与上面三个键保持同一集合而留的编译期断言。 */
export type _WriteViewKeysMatch = FoundationWriteModelCode extends keyof WriteViewOf
  ? keyof WriteViewOf extends FoundationWriteModelCode ? true : never
  : never
