/**
 * 短信渠道（`system_sms_channel`）的**对外形状**：读行、写响应、分页。
 *
 * 与 Kotlin `generated/entity/SmsChannel.kt` + `generated/dto` 同一位置、同一职责 ——
 * 只有「数据长什么样」，没有一句业务判断、没有一次库访问。
 *
 * ## 键序是契约，不是风格
 *
 * `JSON.stringify` 保序、对拍按字节比，所以下面每个接口的属性声明顺序**就是**响应里的
 * 键顺序。JVM 的顺序来自三段的拼接（`dept-read.ts` 文件头有同一份推导）：
 *
 * ```
 * 标量（实体接口的声明序，等于字母序）
 *   → 关联（声明序）
 *   → <关联名>Id（声明序，AssociationIdPropertyWriter 追加）
 *   → <属性>_dictText（字母序）
 * ```
 *
 * 写响应多两个「头部」键位（`updater` / `creator`）与它们的 id 视图 —— 见
 * {@link SmsChannelWriteView}。
 *
 * ## 读侧没有 `apiKey` / `apiSecret`
 *
 * 契约 `MODEL:smsChannel` 的 `excludePaths` 是 `["apiKey","apiSecret"]`，所以
 * `get` / `page` / 六个别名 / `list-by-condition` 四条读路径里这两列**永远不出现**；
 * 但 `create` / `upsert` 的响应里有（`modifiedEntity` 是草稿 ∪ 拦截器补的属性，
 * `excludePaths` 只作用于读侧的 `responseFetcher`）。
 *
 * 实测（`/root/wt-probe/sms/k1.py`、`w1.py`，JVM `:48095`）：
 *
 * | 端点 | `apiKey` | `callbackUrl` |
 * | --- | --- | --- |
 * | `get` / `page` / `simple-list` | 无 | 有值才有（`id=7` 是 `""`，键在、值空） |
 * | `create` 全字段 | **有** | 有 |
 *
 * 把两者合并成一个类型会让读侧凭空多出两个键 —— 那一列一旦漏进 `get` 的响应，
 * 等价于把渠道密钥读给任何有页面权限的人。
 */

/**
 * 渠道行（`get` / `page` / `simple-list` / `list-all-simple` / `list-by-condition`、
 * 以及模板与日志里内联的 `channel` 对象）。
 *
 * 键序：`id, createTime, [updateTime], [callbackUrl], code, [remark], signature,
 * status, [status_dictText]`。
 *
 * - `updateTime` / `callbackUrl` / `remark` 为 `NULL` 时**整个键不出现**
 *   （Jimmer 的 `NON_NULL` 序列化）。空串是另一回事：`id=7` 的 `callback_url = ''`
 *   在响应里是 `"callbackUrl": ""`（`k1.py`），把空串当 `null` 过滤掉会让前端
 *   `callbackUrl === ''` 的分支永远走不到。
 * - `status_dictText` 是 `common_status` 的翻译，**字典里查不到时整个键缺失**
 *   （不是空串）：`create {"status":99}` 之后 `get` 回
 *   `{…,"status":99}`、没有 `status_dictText`（`k2.py`）。
 */
export interface SmsChannelView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly callbackUrl?: string
  readonly code: string
  readonly remark?: string
  readonly signature: string
  readonly status: number
  readonly status_dictText?: string
}

/**
 * `create` / `upsert` 的响应形状（Jimmer `modifiedEntity`），**键序即声明序**。
 *
 * 与读侧的四点不同，全部来自 `w1.py` / `w2.py` 实测：
 *
 * 1. `apiKey` / `apiSecret` **在**（见文件头）；
 * 2. `updater` / `creator` 与它们的 id 视图 `updaterId` / `creatorId` 同时出现，
 *    值是裸 id 字符串；
 * 3. 没提交过的列键缺失 —— `create {"code","signature","status"}` 的响应里没有
 *    `apiKey` / `callbackUrl` / `remark`，哪怕库里的 `remark` 是 NULL；
 * 4. `upsert` 命中**已有行**时没有 `creator` / `creatorId`
 *    （`includeCreator = false`），除非请求体里提交了 `creatorId` —— 那时
 *    `creator` 与 `creatorId` 一起出现（`w2.py`：`{"creatorId":5}` →
 *    `"creator":"5","creatorId":"5"`；`{"creatorId":null}` → **没有** `creator` 键，
 *    但 `"creatorId":null` 在）。
 *
 * 为什么除头部之外全是可选：这个接口描述的是 `writeView` 的**求和**形状
 * （「加载过且非 null 才有键」），不是某一个端点的定值。`code` / `signature` /
 * `status` 在 `create` / `upsert` 上运行期必然有值（契约里它们 `required`），
 * 由 `tests/channel-write.test.ts` 逐条断言键集与键序，而不是靠类型表达
 * 「这一次一定有」。
 */
export interface SmsChannelWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  /** 当前用户（上下文覆盖提交值）；无登录上下文时缺键。 */
  readonly updater?: string
  /** `create` 恒在；`upsert` 只在提交了 `creatorId` 时在。 */
  readonly creator?: string
  readonly apiKey?: string
  readonly apiSecret?: string
  readonly callbackUrl?: string
  readonly code?: string
  readonly remark?: string
  readonly signature?: string
  readonly status?: number
  /** `updater` 的 id 视图：与 `updater` 同值同现。 */
  readonly updaterId?: string
  /** `creator` 的 id 视图：与 `creator` 同值同现（`null` 时键在、值为 `null`）。 */
  readonly creatorId?: string | null
  /** `common_status` 的翻译；字典里查不到时**没有这个键**。 */
  readonly status_dictText?: string
}
