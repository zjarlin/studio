/**
 * 短信发送日志（`system_sms_log`）的对外形状。
 *
 * 这张表是三个模型里最宽的一份（21 个可空标量 + 2 个关联 + 2 个外键 + 3 个字典翻译），
 * 键序的推导规则与其余两个模型相同（标量 → 集合 → 关联 → id 视图 → 字典翻译），
 * 但因为标量多达 21 个，**实测清单不能靠推理补**。
 *
 * ## 读侧实测（`k1.py`，一行真数据的完整键序）
 *
 * ```
 * id, createTime, updateTime, apiRequestId, apiSendCode, apiSendMsg, apiTemplateId,
 * channelCode, mobile, receiveStatus, sendStatus, sendTime, templateCode,
 * templateContent, templateType, userId, userType, templateParams,
 * channel, template, channelId, templateId,
 * receiveStatus_dictText, sendStatus_dictText, templateType_dictText
 * ```
 *
 * 两处容易推错的地方：
 *
 * 1. **`templateParams` 在 `userId` / `userType` 之后**（`Map<String,String>` 是
 *    `@Serialized`，排在普通标量之后），而 `channel` / `template` 两个关联又在其后；
 * 2. **`template` 对象里嵌了 `channel` 与 `channelId`** —— 契约
 *    `MODEL:smsLog.fetchPaths` 是 `["channel.*","channelId","template.*",
 *    "template.channel.*","template.channelId","templateId"]`，两层关联都 fetch 了。
 *    所以 {@link SmsLogView.template} 的类型是模板读行（含它自己的 `channel`），
 *    不是「模板的精简版」。
 *
 * ## 空行的形状
 *
 * `POST /system/sms-log/create {}` 能建成一行（21 个业务标量全可空），读回来是
 * `['id','createTime','updateTime','channelId','templateId']` —— 两个 id 视图
 * **恒在**且是 `null`，其余全缺（`k1.py` 的第二行）。
 */

import type { SmsChannelView } from './sms-channel-model.ts'
import type { SmsTemplateView } from './sms-template-model.ts'

/**
 * 日志行。
 *
 * 键序见文件头。`userId` 是 `bigint` → **字符串**（19 位编号过 `number` 会丢精度）；
 * 其余整数列是 `Int` → `number`。
 */
export interface SmsLogView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly apiReceiveCode?: string
  readonly apiReceiveMsg?: string
  readonly apiRequestId?: string
  readonly apiSendCode?: string
  readonly apiSendMsg?: string
  readonly apiSerialNo?: string
  readonly apiTemplateId?: string
  readonly channelCode?: string
  readonly mobile?: string
  readonly receiveStatus?: number
  readonly receiveTime?: string
  readonly sendStatus?: number
  readonly sendTime?: string
  readonly templateCode?: string
  readonly templateContent?: string
  readonly templateType?: number
  readonly userId?: string
  readonly userType?: number
  /** `Map<String,String>`：值按 `String` 强转（`{"a":1}` 读回 `{"a":"1"}`）。 */
  readonly templateParams?: Readonly<Record<string, string | null>>
  readonly channel?: SmsChannelView
  /** 模板对象，**含它自己的 `channel` 与 `channelId`**（两层 fetch）。 */
  readonly template?: SmsTemplateView
  /** 恒在，关联查不到时是 `null`。 */
  readonly channelId: string | null
  /** 恒在，关联查不到时是 `null`。 */
  readonly templateId: string | null
  readonly receiveStatus_dictText?: string
  readonly sendStatus_dictText?: string
  readonly templateType_dictText?: string
}

/**
 * `create` / `upsert` 的响应形状，键序即声明序。
 *
 * 与读侧的差别集中在一处：**关联只回裸 id 字符串**。`create {"channelId":4,
 * "templateId":19,…}` 的响应里是 `"channel":"4","template":"19"`，夹在最后一个
 * 标量之后、`updaterId` 之前（`w1.py`）。整行没提交任何标量时只有
 * `id, createTime, updateTime, updater, creator, updaterId, creatorId` 七个键。
 *
 * 三个字典翻译同理：查不到的码**整键缺失**（`k2.py` 的 `receiveStatus:99`）。
 */
export interface SmsLogWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  readonly updater?: string
  readonly creator?: string
  readonly apiReceiveCode?: string
  readonly apiReceiveMsg?: string
  readonly apiRequestId?: string
  readonly apiSendCode?: string
  readonly apiSendMsg?: string
  readonly apiSerialNo?: string
  readonly apiTemplateId?: string
  readonly channelCode?: string
  readonly mobile?: string
  readonly receiveStatus?: number
  readonly receiveTime?: string
  readonly sendStatus?: number
  readonly sendTime?: string
  readonly templateCode?: string
  readonly templateContent?: string
  readonly templateType?: number
  readonly userId?: string
  readonly userType?: number
  readonly templateParams?: Readonly<Record<string, string | null>>
  /** 裸 id 字符串。 */
  readonly channel?: string
  /** 裸 id 字符串。 */
  readonly template?: string
  readonly updaterId?: string
  readonly creatorId?: string | null
  readonly channelId?: string | null
  readonly templateId?: string | null
  readonly receiveStatus_dictText?: string
  readonly sendStatus_dictText?: string
  readonly templateType_dictText?: string
}
