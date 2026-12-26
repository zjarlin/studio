/**
 * 岗位的**模型层**：对外可见的行形状与写入形状。
 *
 * 与 Kotlin `generated/entity` + `generated/dto` 同一位置、同一职责 —— 只有
 * 「数据长什么样」，没有一句业务判断、没有一次库访问。读侧与写侧都从这里取类型，
 * 于是「读的行缺一个键」「写的行多一个键」这类漂移在编译期就现形。
 *
 * ## 三种形状，三份契约，不要合并
 *
 * | 形状 | 端点 | 特征 |
 * | --- | --- | --- |
 * | {@link PostView} | `simple-list` 一族 / `page` / `get` / `POST list-by-condition` | `status_dictText` **恒在**（查不到是空串） |
 * | {@link PostWriteView} | `create` / `upsert` | `status_dictText` **查不到就缺键**；多四个 `updater*` / `creator*` |
 * | {@link PostPage} | `page` | 只有 `list` + **字符串** `total` |
 *
 * 读侧与写侧的差别不是笔误：读侧走 `ResponseFetcher`，字典翻译后的属性被声明成
 * 非空 `String`；写侧回的是 `modifiedEntity`（草稿 ∪ 拦截器补的属性），字典查不到
 * 时那个键根本没被写进去。182 逐条实测过，合并任意两项都会让一端多出/少掉键。
 */

/**
 * 提交给写端点的条件集合：参数名 → 原始字符串值。
 *
 * 全是字符串，解析（trim / 逗号切分 / `name[]` 回退）在 `parameterConditions`
 * 里做一次；本层只当搬运工，避免出现第二份会分叉的解析。
 */
export type PostConditions = Readonly<Record<string, readonly string[]>>

/**
 * 岗位行形状（六个 `SIMPLE_LIST` 别名 / `page` / `get` / `POST list-by-condition`）。
 *
 * 键序即响应里的键顺序（`JSON.stringify` 保序，对拍按字节比）：
 * `id, createTime, updateTime, code, name, remark, sort, status, status_dictText`。
 *
 * `null` 值**整个键不出现**（Jimmer 的 `NON_NULL` 序列化）：实测 `id=7` 的
 * `remark` 在库里是 `NULL`，响应里没有这个键；而 `id=2` 是空串 `""`，键在、值空。
 * 把空串当 `null` 过滤掉会让前端 `remark === ''` 的分支永远走不到。
 */
export interface PostView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly code: string
  readonly name?: string
  readonly remark?: string
  readonly sort?: number
  readonly status: number
  readonly status_dictText: string
}

/** `/system/post/page` 的响应：`total` 是**字符串**（Kotlin `PageResult.total: Long`）。 */
export interface PostPage {
  readonly list: readonly PostView[]
  readonly total: string
}

/**
 * 写响应的键集合（Jimmer `modifiedEntity`），**键序即声明序**。
 *
 * 三处与读侧不同，都来自 182 实测：
 *
 * 1. `status_dictText` 查不到字典时**整个键缺失**（读侧是空串）；
 * 2. `updater` / `creator` 与它们的 id 视图 `updaterId` / `creatorId` **同时**出现，
 *    值是裸 id 字符串（读侧根本没有这四个键 —— 契约 `MODEL:post` 的
 *    `fetchPaths` 是空数组）；
 * 3. 没提交过的列**键缺失**，`upsert` 命中已有行时尤其明显：
 *    `{"id":4,"code":"user","status":0}` 的响应里没有 `sort` / `remark`
 *    （库里明明是 4 / NULL）。
 *
 * 为什么除三个时间/主键外**全是可选**：这个接口描述的是 `writeView` 的求和形状
 * （「加载过且非 null 才有键」），不是某一个端点的定值。`code` 与 `status` 在
 * `create` / `upsert` 上运行期必然有值（契约里它们 `required && createWritable`，
 * 两条分支都先过 CREATE 阶段校验），由 `tests/post-write.test.ts` 逐条断言键集与键序，
 * 而不是靠类型去表达「这一次一定有」。
 */
export interface PostWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  /** 当前用户（`withWriteContext` 写入）；无登录上下文时缺键。 */
  readonly updater?: string
  /** `create` 恒在；`upsert` 只在提交了 `creatorId` 时在。 */
  readonly creator?: string
  /** 提交过就有；`code` 在 `create` / `upsert` 上必然有。 */
  readonly code?: string
  readonly name?: string
  readonly remark?: string
  readonly sort?: number
  /** 提交过就有；`create` / `upsert` 上必然有。 */
  readonly status?: number
  /** `updater` 的 id 视图：与 `updater` 同值同现。 */
  readonly updaterId?: string
  /** `creator` 的 id 视图：与 `creator` 同值同现。 */
  readonly creatorId?: string
  /** `common_status` 的翻译；字典里查不到时**没有这个键**。 */
  readonly status_dictText?: string
}
