/**
 * 短信模板（`system_sms_template`）的对外形状。
 *
 * 键序推导与 {@link ./sms-channel-model.ts} 完全相同（标量 → `@Serialized` 集合
 * → 关联 → 关联 id 视图 → 字典翻译），差别只在属性集合。
 *
 * ## 读侧三处实测（`k1.py` / `t1.py` / `t3.py`）
 *
 * 1. **`channelId` 恒在**，值可以是 `null`。库里 `channel_id = 999999`（指向不存在的
 *    渠道）时响应是 `"channelId": null` 且**没有** `channel` 键 —— 关联查不到 → 关联
 *    缺失，而 `AssociationIdPropertyWriter` 只要关联被 fetch 过就写 id 视图，
 *    值取 `associated?.id`（`k1.py` 的 `T1` 行）。
 * 2. **`params` 的位置在 `type` 之后**，不在字母序里 —— `@Serialized List<String>`
 *    在 Jimmer 的属性排序里排在普通标量之后（同族的 `templateParams` 在
 *    `sms-log-model.ts`）。
 * 3. `params` 三态：`[]` → 键在、值 `[]`（`id=12`）；`null` → 键缺失；
 *    有值 → 元素是**字符串**（`[1,2]` 写进去读回来是 `["1","2"]`）。
 */
import type { SmsChannelView } from './sms-channel-model.ts'

/**
 * 模板行（`get` / `page` / 六个别名 / `list-by-condition`）。
 *
 * 键序：`id, createTime, [updateTime], [apiTemplateId], code, content, name,
 * [remark], status, type, [params], [channel], channelId, [status_dictText],
 * [type_dictText]`。
 */
export interface SmsTemplateView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly apiTemplateId?: string
  readonly code: string
  readonly content: string
  readonly name: string
  readonly remark?: string
  readonly status: number
  readonly type: number
  /** `[]` 是「提交过空数组」，缺键是库里的 `NULL` —— 两者不同。 */
  readonly params?: readonly (string | null)[]
  /** 渠道对象：只在 `channel_id` 指向的行**存在**时出现；键集同渠道读行（无密钥两列）。 */
  readonly channel?: SmsChannelView
  /** 关联的 id 视图：**恒在**，关联查不到时是 `null`。 */
  readonly channelId: string | null
  readonly status_dictText?: string
  readonly type_dictText?: string
}

/**
 * `create` / `upsert` 的响应形状，键序即声明序。
 *
 * 与读侧的三点不同（`w1.py` / `w2.py`）：
 *
 * 1. `channel` 是**裸 id 字符串**（`"4"`），不是对象 —— `modifiedEntity` 里的关联
 *    只有一个 id，序列化走 `IdOnlyValueSerializer`；
 * 2. `channelId` 出现在 `creatorId` **之后**，且只在「提交过 `channelId` 或
 *    `channel`」时出现：`create {"…","channelId":null}` → `"channelId":null` 在、
 *    `channel` 不在；`create` 完全没提渠道 → 两个键都缺（`w1.py`）；
 * 3. `params` 与 `remark` / `apiTemplateId` 一样「提交了才有」。
 *
 * `status_dictText` / `type_dictText` 在字典查不到时**整键缺失**
 * （`create {"status":99,"type":99}` 的响应里两个键都没有，`k2.py`）。
 */
export interface SmsTemplateWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  readonly updater?: string
  readonly creator?: string
  readonly apiTemplateId?: string
  readonly code?: string
  readonly content?: string
  readonly name?: string
  readonly remark?: string
  readonly status?: number
  readonly type?: number
  readonly params?: readonly (string | null)[]
  /** 裸 id 字符串，不是对象。 */
  readonly channel?: string
  readonly updaterId?: string
  readonly creatorId?: string | null
  readonly channelId?: string | null
  readonly status_dictText?: string
  readonly type_dictText?: string
}
