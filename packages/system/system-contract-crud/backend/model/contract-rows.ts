/**
 * 行**序列化**：库交回的一行 → 旧协议响应里的那个对象。
 *
 * ## 键序：**实测白名单**，不是契约声明序
 *
 * 这个文件原先写的是「键序 = 契约 `properties` 的声明序」，理由是「契约的
 * `properties` 就是 Jimmer 的 `allScalarFields()` 顺序」。**那条推理是错的**，
 * 本轮把 18 个模型逐行插库再 `GET /xxx/get` 读回 `Object.keys`（探针
 * `/tmp/keyprobe3.py`，结果 `/tmp/keyorder_full.json`）之后发现两处系统性偏差：
 *
 * | 偏差 | 具体 |
 * | --- | --- |
 * | 三个键**恒不出现** | `updater` / `creator` / `deleted` —— 18 个模型全部实测，尽管它们在契约里有 `type`、库里也有列 |
 * | 关联对象**前置**于它的 id 视图 | `… device, processor, deviceId, processorId`（不是 `device, deviceId, processor, processorId`） |
 * | `_dictText` 恒**最后** | 与「先写全部标量、最后补字典翻译」一致 |
 * | 个别模型有特殊位次 | `iotAlertConfig` 的 `sceneRules` 排在 `pushRecipients` 之前；`iotDeviceCommandLog` 响应里**没有** `device` / `deviceId`（契约有，但 `fetchPaths` 里没有它，JVM 就不输出） |
 *
 * 「契约声明序」在 14 个模型上恰好对，差的 4 个正是上表前两行。所以键序只能按
 * **实测**给（{@link KEY_ORDER}），契约声明序退化成「实测没覆盖到的模型的兜底」——
 * 兜底仍然剔除那三个恒缺席的键，否则新模型的响应会凭空多三个键。
 *
 * 为什么要这么较真：`'x' in row` 从 `false` 变 `true` 是**前端分支**，而键序是
 * 按键渲染的表格的列顺序。「响应里多一个键」不会报错，只会让某个页面多一列空白。
 *
 * ## 另外两条判据（与键序无关，但同样是实测出来的）
 *
 * 1. **编号一律十进制字符串**。`bigint` 列经 `cast(… as text)` 出来就是字符串；
 *    `int32` 契约属性要折回**数字**（契约 `type: integer` + `format: int32`）。
 *    按列类型（而不是契约类型）收口会让 `mailAccount.port` 变成 `"465"`。
 * 2. **时间列 `yyyy-MM-dd HH:mm:ss`**（截到秒、本地墙钟）。直出 `Date` 会被
 *    `JSON.stringify` 成 ISO 且带时区，与 JVM 的 `LocalDateTime` 差 8 小时。
 * 3. **`@IdView` 属性给 `null` 时键仍在**（`mailLog.accountId: null`、
 *    `iotDeviceCommandLog.thingModelId: null`），而普通标量给 `null` 时键缺席。
 *    判据是契约的 `referencePropertyName`：有它 = id 视图 = 由 Jimmer 的
 *    `Issue` 补齐、恒非 `undefined`。见 {@link isIdView}。
 */

import { dateTimeText, optional, optionalInt } from '@zjarlin/system-api/backend'
import { jsonTokenText, parseJsonPreservingNumbers } from '@zjarlin/platform-http/shared'
import type { ContractCrudSpec, ContractProperty } from './contract-spec.ts'

/** 一行原始数据：属性名 → 库交回的值。 */
export type Row = Readonly<Record<string, unknown>>

/**
 * **实测**的响应键序（`/get`、`page`、六个别名、`list-by-condition` 共用一套）。
 *
 * 来源：18 个模型各插一行（全列填非空值）→ `GET /xxx/get?id=` → 读 `Object.keys`。
 * 三个模型当时拿不到，用单独探针补齐（`iotThingBinding` / `iotDriverBinding` /
 * `iotSceneRule` 是后补的；`iotRule` 的 `/get` 在 JVM 上恒 500，所以按契约声明序
 * 剔除三列给出；`storedFile` 的 `/get` 是 404，键序取它的 `page`）。
 *
 * 维护规则：新增模型时**先插一行读回来看**，再把结果抄进来。按契约推会错在
 * 关联对象的位次上（见文件头）。
 */
export const KEY_ORDER: Readonly<Record<string, readonly string[]>> = {
  iotAlertConfig: [
    'id', 'createTime', 'updateTime', 'tenantId', 'status', 'name', 'description', 'level',
    'receiveTypes', 'smsTemplateCode', 'mailTemplateCode', 'notifyTemplateCode',
    'sceneRules', 'pushRecipients', 'sceneRuleIds', 'pushRecipientIds',
  ],
  // ⚠️ 没有 `device` / `deviceId`：契约里有，但 `fetchPaths` 里没有设备对象，
  // JVM 的 `ResponseFetcher` 也就不取（实测两次，换行、换租户都一样）。
  iotDeviceCommandLog: [
    'id', 'createTime', 'updateTime', 'errorMessage', 'protocolType', 'requestParams',
    'responseResult', 'success', 'tenantId', 'thingModel', 'thingModelId',
  ],
  iotDeviceData: [
    'id', 'createTime', 'updateTime', 'deviceId', 'attributeKey', 'attributeValue',
    'description', 'uploadTime',
  ],
  iotDeviceEvent: [
    'id', 'createTime', 'updateTime', 'description', 'eventContent', 'eventTime', 'eventType',
    'tenantId', 'device', 'deviceId',
  ],
  iotDriverBinding: [
    'id', 'createTime', 'updateTime', 'tenantId', 'status', 'ownerNodeId', 'capabilityKey',
    'capabilityVersion', 'configuration',
  ],
  iotFaultAlarm: [
    'id', 'createTime', 'updateTime', 'tenantId', 'alarmContent', 'alarmLevel', 'alarmStatus',
    'alarmTime', 'alarmType', 'faultType', 'metricCode', 'metricName', 'metricValue',
    'processDescription', 'processStatus', 'processTime', 'recoverTime', 'remark',
    'ruleCode', 'ruleName', 'thresholdValue', 'triggerSource', 'device', 'processor',
    'deviceId', 'processorId',
  ],
  // `config` 排在 `name` **之前**（契约里它在 `deleted` 之后、`name` 之前，一致）。
  iotProtocol: [
    'id', 'createTime', 'updateTime', 'config', 'name', 'protocolKey', 'protocolType',
    'builtin', 'protocolCategory', 'boundedContext', 'communicationModel', 'pointTerm',
    'addressTerm', 'description',
  ],
  // ⚠️ 没有 `protocol` / `protocolId`：契约里 `protocolId` 有列、`protocol` 是关联，
  // 但两者都不在 JVM 的响应里（实测）。
  iotProtocolField: [
    'id', 'createTime', 'updateTime', 'fieldGroup', 'fieldKey', 'label', 'term', 'dataType',
    'required', 'defaultValue', 'valueRange', 'howToFill', 'pitfall', 'sortNo',
  ],
  iotPushRecipient: ['id', 'createTime', 'updateTime', 'tenantId', 'status', 'name', 'email', 'mobile'],
  // `/get` 在 JVM 上恒 500（`IotRuleExpression` 多态反序列化失败），键序按契约
  // 声明序剔除 `updater` / `creator` / `deleted` 给出 —— 这是本表**唯一**一条
  // 不是实测的条目，且它只影响 TS 侧（JVM 侧没有可对照的响应）。
  iotRule: ['id', 'createTime', 'updateTime', 'remark', 'ruleName', 'status', 'tenantId', 'triggerWhen', 'disableWhen'],
  iotSceneRule: [
    'id', 'createTime', 'updateTime', 'tenantId', 'status', 'name', 'description',
    'lastTriggerTime', 'triggers', 'actions',
  ],
  iotThingBinding: [
    'id', 'createTime', 'updateTime', 'tenantId', 'status', 'ownerNodeId',
    // `connectionBindingId` 曾经漏在这里 —— 它不是「少一个键」而已：`rowOf()` 按
    // `keyOrderOf()` 迭代，**不在键序里的列整键不出现**。于是 `/iot/thing-binding/get`
    // 的响应里没有这一位，而它是点位绑定指向「现场连接绑定」的唯一线索
    // （前端据此知道这一批点位走哪条连接配置）。实测 JVM：它排在 `ownerNodeId`
    // 之后、`capabilityKey` 之前（`/page` 与 `/get` 逐字相同，同一个 DTO）。
    'connectionBindingId',
    'capabilityKey', 'capabilityVersion', 'configuration', 'thingModel', 'thingModelId',
  ],
  iotThingModel: [
    'id', 'createTime', 'updateTime', 'accessMode', 'dataType', 'description', 'identifier',
    'name', 'type', 'unit', 'protocolSpec', 'eventSpec', 'serviceSpec', 'propertySpec',
  ],
  // ⚠️ `password` **恒不出现**（有列、契约也有，但 JVM 的 DTO 没声明它）。
  mailAccount: ['id', 'createTime', 'updateTime', 'host', 'mail', 'port', 'sslEnable', 'starttlsEnable', 'username'],
  mailLog: [
    'id', 'createTime', 'updateTime', 'content', 'fromMail', 'sendException', 'sendMessageId',
    'sendStatus', 'sendTime', 'title', 'userId', 'userType', 'toMails', 'ccMails', 'bccMails',
    'params', 'account', 'template', 'accountId', 'templateId',
  ],
  mailTemplate: [
    'id', 'createTime', 'updateTime', 'code', 'content', 'name', 'nickname', 'remark', 'status',
    'title', 'params', 'account', 'accountId',
  ],
  oauth2Client: [
    'id', 'createTime', 'updateTime', 'accessTokenValiditySeconds', 'additionalInformation',
    'authorities', 'clientId', 'authorizedGrantTypes', 'description', 'autoApproveScopes', 'logo',
    'name', 'refreshTokenValiditySeconds', 'secret', 'status', 'redirectUris', 'resourceIds', 'scopes',
  ],
  storedFile: [
    'id', 'createTime', 'updateTime', 'name', 'path', 'size', 'type', 'publicAccess',
    'contentSha256', 'url',
  ],
}

/**
 * 三个**恒不出现在任何响应里**的键。
 *
 * `updater` / `creator` 是 `@ManyToOne(Staff)` + `@IdView`，JVM 的 `ResponseFetcher`
 * 只取标量与白名单里的关联，这两条都没进；`deleted` 是 `@LogicalDeleted`，
 * Jimmer 在 DTO 投影时把它剥掉。18 个模型逐行实测（各插一行读回），全部如此。
 *
 * 写侧响应里前两个**会**出现（`modifiedEntity` 走的是另一套 DTO），所以这张表
 * 只给读侧用，别拿去修剪写响应。
 */
const READ_ABSENT: ReadonlySet<string> = new Set(['updater', 'creator', 'deleted'])

/** 一个属性是不是 `@IdView`（契约 `referencePropertyName` 非空）。 */
export function isIdView(property: ContractProperty): boolean {
  return property.referenceProperty !== null
}

/**
 * 读侧键序：实测优先，兜底「契约声明序 − {@link READ_ABSENT}」。
 *
 * 兜底只在新模型还没被探针覆盖时生效；它的错法（关联对象顺序）比「多三个键」轻。
 */
export function keyOrderOf(spec: ContractCrudSpec): readonly string[] {
  const measured = KEY_ORDER[spec.modelCode]
  if (measured !== undefined) {
    return measured
  }
  return spec.properties.map((property) => property.name)
    .filter((name) => !READ_ABSENT.has(name))
}

/**
 * 写侧键序：契约声明序（= 实体属性序），把 **id 视图挪到末尾**。
 *
 * 实测（`/tmp/crprobe.py`，13 个模型逐个 `POST /create` 读回 `Object.keys`）：
 *
 * ```
 * create  → id, createTime, updateTime, updater, creator, <其余标量与关联，契约序>,
 *           updaterId, creatorId, <id 视图（deviceId / sceneRuleIds / …）>, [status_dictText]
 * ```
 *
 * 两处与读侧**不同源**，所以不能复用 {@link KEY_ORDER}：
 *
 * | 位 | 读侧 | 写侧 |
 * | --- | --- | --- |
 * | `updater` / `creator` / `deleted` | 恒缺席 | 恒出现（前两个是裸 id 字符串，`deleted` 在 submit 或默认值时出现） |
 * | id 视图（`deviceId`、`sceneRuleIds`…） | 紧跟它的关联对象之后 | 全体挪到 `creatorId` 之后 |
 *
 * 写侧还多两个**契约里没有**的键：`updaterId` / `creatorId`（`updater` / `creator`
 * 的 id 视图，Jimmer 的 `Staff` 关联平铺出来的）。它们的值就是上下文用户 id，
 * 由 {@link writeRowOf} 补。
 */
/** 「无列的 id 列表」：写侧响应里与会话 id 视图一起后置（见 {@link writeKeyOrderOf}）。 */
export function isIdListProperty(spec: ContractCrudSpec, property: ContractProperty): boolean {
  return !spec.columnTypes.has(property.name)
    && property.type === 'array'
    && property.arrayItemType === 'integer'
}

export function writeKeyOrderOf(spec: ContractCrudSpec): readonly string[] {
  const tail = (property: ContractProperty): boolean =>
    isIdView(property) || isIdListProperty(spec, property)
  const scalars = spec.properties.filter((property) => !tail(property)).map((property) => property.name)
  const idViews = spec.properties.filter(tail).map((property) => property.name)
  return [...scalars, 'updaterId', 'creatorId', ...idViews]
}

/**
 * 一行 → 读侧响应对象（`page` / `get` / 六别名 / `list-by-condition` 共用）。
 *
 * `extras` 是**关联投影**、`_dictText` 与计算值（`storedFile.url`）：调用方算好之后
 * 塞进来，本函数只负责按 {@link keyOrderOf} 把它们摆到正确的位置上。
 *
 * 这样分的理由：关联投影要发第二条 SQL（`device` 去查 `iot_device`），而「键序长
 * 什么样」是契约的知识。混在一处会让序列化变成异步的，也让「只想看看某行的形状」
 * 必须先连库。
 *
 * ## 三个容易踩空的分支
 *
 * 1. **`extras` 里有、但键序里没有的键**（`status_dictText`）：追加在末尾。
 *    `_dictText` 恒最后是实测的（Jimmer 先写全部标量、最后补字典翻译）。
 * 2. **键序里有、但这张表没那一列的键**（`configuration` 在有的库上是无列的
 *    契约属性、`url` 是纯计算值）：跳过 —— `extras` 没给就说明这一位不该出。
 * 3. **id 视图给 `null`**：键仍在（见 {@link isIdView}）。这是唯一一处「值为
 *    `null` 但键不缺席」的地方，判据是契约的 `referencePropertyName`。
 *
 *    这一条对**有列**和**无列**两种 id 视图都成立 —— 实测 JVM
 *    （`/system/mail-log/page` 的两行 `accountId: null` / `templateId: null`、
 *    `/system/mail-template/page` 第二行的 `accountId: null`）：
 *
 *    ```json
 *    {"id":"8990000000000000002","createTime":"…","title":"emptyparam",
 *     "params":{},"accountId":null,"templateId":null}
 *    ```
 *
 *    在此之前这里只有**无列**那一支给 `null`，有列的 id 视图走 `cellOf()` 拿回
 *    `ABSENT` ⇒ 键缺席。症状是前端 `'accountId' in row` 为假 —— 与 JVM 不同形。
 */
/**
 * **强类型 DTO 槽位**的响应归一：模型 + 属性 → 一个纯函数。
 *
 * ## 为什么需要这一层
 *
 * `cellOf()` 的分派判据是**契约类型**（`integer` / `string` / `object` …）。
 * 但契约里 `protocolSpec` 这类属性的类型是 `object`，而 JVM 上它是**强类型 DTO**：
 * DTO 的子键在 Jackson 序列化时**恒全出**（缺席补 `null`），未知键被 Jackson 丢掉。
 * 两者对同一个 `jsonb` 列给出**不同形状**：
 *
 * | 库里 | JVM | 契约类型分派（修复前） |
 * | --- | --- | --- |
 * | `{"s7":{"byteOffset":0}}` | `{"modbus":null,"s7":{"area":null,"areaNumber":null,"byteOffset":0,"bitOffset":null}}` | `{"s7":{"byteOffset":0}}` |
 * | `{"modbus":{"offset":1,"zzz":9},"top":5}` | `{"modbus":{"offset":1},"s7":null}` | 原样，连 `top` / `zzz` 一起 |
 *
 * 这不是「多几个键」的审美问题：`row.protocolSpec.s7.bitOffset` 从 `undefined`
 * 变 `null`，前端的 `?? null` 与直接取会走到不同分支。
 *
 * ## 为什么按「模型 + 属性」而不是按「契约类型」
 *
 * 同一张表里可能既有 DTO 槽位（`protocolSpec`）又有真的自由 JSON（`config`）。
 * 按类型分派会把后者也归一，那是**改数据**而不是**对齐协议**。
 * 这张表因此逐条手写、逐条实测 —— 与 `KEY_ORDER` 同一个性质。
 */
const DTO_NORMALIZERS: Readonly<Record<string, Readonly<Record<string, (value: unknown) => unknown>>>> = {
  /** `IotDriverBinding.configuration` 是裸 `Object`：标量也按 JSON 原值透传。 */
  iotDriverBinding: {
    configuration: jsonAnyOf,
  },
  /**
   * `iot_thing_model` 的四个 `*Spec`。
   *
   * 四个 DTO 形状各不相同（见 `declaration.ts` 的 `thingModelViewOf` 注释）：
   * `protocolSpec` 是 `{modbus, s7}` 两键恒在且子键也恒在；`serviceSpec` 只有
   * `value`；`eventSpec` / `propertySpec` 一个可序列化字段都没有，因此**列非空
   * 就出空对象**（库里 `property_spec` 存的就是空对象，JVM 回 `"propertySpec":{}`）。
   */
  iotThingModel: {
    protocolSpec: thingProtocolSpecOf,
    serviceSpec: thingServiceSpecOf,
    eventSpec: emptyDtoOf,
    propertySpec: emptyDtoOf,
  },
}

/** 任意 JSON 列的原文 → 标量 / 数组 / 对象；历史非法文本保留原值。 */
function jsonAnyOf(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (text.length === 0) return null
  try {
    return parseJsonPreservingNumbers(text)
  } catch {
    return value
  }
}

/**
 * `protocolSpec` 归一（`IotThingModelProtocolSpec`）。
 *
 * `modbus` 只有 `offset`、`s7` 只有 `area` / `areaNumber` / `byteOffset` /
 * `bitOffset`；未知键丢，子键缺席补 `null`，两个子对象本身缺席补 `null`。
 *
 * 非对象值（实测库里有一行 `{"modbus": 1}`）→ 该子对象按缺席处理，即 `null`。
 * JVM 上这一行让**整页 500**（Jackson 转不了 `IotThingProtocolSpec`）；这里按
 * 「值坏 → 该位缺席」处理，是台账里已记的**有意偏离**。
 */
function thingProtocolSpecOf(value: unknown): unknown {
  const source = asJsonObject(value)
  if (source === undefined) return ABSENT
  const modbus = asJsonObject(source['modbus'])
  const s7 = asJsonObject(source['s7'])
  return {
    modbus: modbus === undefined ? null : { offset: numberOf(modbus['offset']) ?? null },
    s7: s7 === undefined ? null : {
      area: textOrNull(s7['area']),
      areaNumber: numberOf(s7['areaNumber']) ?? null,
      byteOffset: numberOf(s7['byteOffset']) ?? null,
      bitOffset: numberOf(s7['bitOffset']) ?? null,
    },
  }
}

/** `serviceSpec` 归一（`IotThingModelServiceSpec`）：DTO 只有 `value`，其余丢掉。 */
function thingServiceSpecOf(value: unknown): unknown {
  const source = asJsonObject(value)
  if (source === undefined) return ABSENT
  return { value: source['value'] ?? null }
}

/**
 * 没有可序列化字段的 DTO：列非空 → 空对象，列空 → 键缺席。
 *
 * 库里存**空对象**的那一列**算非空**（实测 `property_spec` 就是那样，JVM 回
 * `"propertySpec":{}`），所以不能用「键数为 0」判空。
 */
function emptyDtoOf(value: unknown): unknown {
  return asJsonObject(value) === undefined ? ABSENT : {}
}

/** JSON 列 → 对象（`jsonb` 驱动已解析；SQLite 交原文，就地解析）。 */
function asJsonObject(value: unknown): Row | undefined {
  if (value === null || value === undefined) return undefined
  let parsed: unknown = value
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.length === 0 || trimmed === 'null') return undefined
    try {
      // **不能**用 `JSON.parse`：`jsonb` 列现在走 `readAs: 'text'`（见
      // `contract-catalog.ts` 的 `descriptorOf`），交回的是库渲染的原文，
      // 19 位整数一过 `JSON.parse` 就舍成附近另一个数，而 JVM 给的是原文。
      parsed = parseJsonPreservingNumbers(trimmed)
    } catch {
      return undefined
    }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  return parsed as Row
}

/** 数字（`numeric` 交字符串、`int` 交 number，两种都收）；判不出来给 `undefined`。 */
function numberOf(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined
  // 保真标记（`JSON.rawJSON`）的原型是 `null`：`String()` / `Number()` 都会抛
  // `TypeError: No default value`。这一档在 JVM 上是 `Double` / `Integer`，
  // 取原文再转数值正是要对齐的形状。
  const token = jsonTokenText(value)
  const parsed = token !== undefined
    ? Number(token)
    : typeof value === 'number' ? value : Number(String(value).trim())
  return Number.isFinite(parsed) ? parsed : undefined
}

/** 非空文本；`null` / 非标量 → `null`（DTO 的 `String?` 槽位）。 */
function textOrNull(value: unknown): string | null {
  // 数字 token 读进 `String` 字段时 Jackson 给的是**原文**（`2121000000000000009`），
  // 而标记上 `String()` 会抛 —— 所以先取 token。
  const token = jsonTokenText(value)
  if (token !== undefined) return token
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return null
}

/** `DTO_NORMALIZERS` 的分派；没有登记就原样返回。 */
function normalizeCellOf(modelCode: string, property: string, value: unknown): unknown {
  const normalizer = DTO_NORMALIZERS[modelCode]?.[property]
  return normalizer === undefined ? value : normalizer(value)
}

export function rowOf(
  spec: ContractCrudSpec,
  row: Row,
  extras: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const byName = new Map(spec.properties.map((property) => [property.name, property] as const))
  for (const name of keyOrderOf(spec)) {
    if (name in extras) {
      assign(out, name, extras[name])
      continue
    }
    const property = byName.get(name)
    if (property === undefined) continue
    if (!spec.columnTypes.has(name)) {
      // 没列、也不是 id 视图 ⇒ 这一位要么是关联对象（`extras` 负责）、要么是
      // 计算值（`url`）。`extras` 没给就是「这一位不出」。
      if (!isIdView(property)) continue
      // id 视图没列（`pushRecipientIds`）：`extras` 会给出它算出来的值；
      // 到这里说明连算都没算 —— 给 `[]`，与 Jimmer 的非空集合 DTO 同形。
      assign(out, name, property.type === 'array' ? [] : null)
      continue
    }
    const cell = cellOf(property, spec.columnTypes.get(name) ?? '', row[name])
    // DTO 归一：`cellOf` 只按契约类型分派（int64 / boolean / object …），
    // 它不知道「这个模型的这一列在 JVM 上是强类型 DTO、要补全子键」。
    // 那张表见 `DTO_NORMALIZERS`。
    const value = cell === ABSENT ? cell : normalizeCellOf(spec.modelCode, name, cell)
    // 有列的 id 视图给 `null` 时**键仍在**（见本节第 3 条）：`cellOf()` 对 `null`
    // 回 `ABSENT` 哨兵，那是「普通标量缺席」的语义，而 id 视图的语义是「外键为空，
    // 但这一位在协议里」。`array` 类型给 `[]`（Jimmer 的非空集合 DTO 同形）。
    if (value === ABSENT && isIdView(property)) {
      assign(out, name, property.type === 'array' ? [] : null)
      continue
    }
    assign(out, name, value)
  }
  for (const [name, value] of Object.entries(extras)) {
    if (name in out) continue
    if (byName.has(name)) continue
    assign(out, name, value)
  }
  return out
}

/**
 * 一行 → 写侧响应对象（`create` / `upsert` 的 `modifiedEntity`）。
 *
 * 与读侧**不同源**：`updater` / `creator` / `deleted` 会出现，id 视图整体后置，
 * 末尾可能多一个 `status_dictText`。键序规则见 {@link writeKeyOrderOf}。
 *
 * ## 为什么这个函数不做「读回一行再序列化」
 *
 * `modifiedEntity` 不是「这行现在的样子」，而是「草稿 ∪ 拦截器补的属性」。
 * 实测（`POST /system/post/upsert {"id":4,"code":"user","status":0,"name":"普通员工2"}`）
 * 响应里**没有** `sort` / `remark`（库里明明是 4 / NULL）—— 回读整行会多给两个键。
 * 所以调用方传进来的 `values` 就是「提交过 + 拦截器补过」的那一份，本函数不查库。
 */
export function writeRowOf(
  spec: ContractCrudSpec,
  values: ReadonlyMap<string, unknown>,
  extras: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const byName = new Map(spec.properties.map((property) => [property.name, property] as const))
  for (const name of writeKeyOrderOf(spec)) {
    if (name in extras) {
      assign(out, name, extras[name])
      continue
    }
    if (!values.has(name)) {
      // **写侧没有「恒在」的键**：`deviceId: null` 之所以出现，是因为客户端提交了
      // 这个键（`null` 也算提交），而不是因为它是 id 视图。没提交就整键缺席 ——
      // 实测 `POST /iot/fault-alarm/create {"alarmContent":"x"}` 的响应里既没有
      // `deviceId` 也没有 `device`，而提交 `{"deviceId":null}` 时第一个出现、第二个仍不出现。
      continue
    }
    const property = byName.get(name)
    const value = values.get(name)
    if (property === undefined) {
      // `updaterId` / `creatorId` 这类契约里没有的键：值已经是字符串，原样给。
      assign(out, name, value === null ? null : value)
      continue
    }
    if (!spec.columnTypes.has(name)) {
      assign(out, name, value)
      continue
    }
    assign(out, name, cellOf(property, spec.columnTypes.get(name) ?? '', value))
  }
  for (const [name, value] of Object.entries(extras)) {
    if (name in out) continue
    assign(out, name, value)
  }
  return out
}

/**
 * 一个单元格 → JSON 值。
 *
 * 分派判据是**契约类型**（`type` + `format`），不是库侧 `data_type`：
 *
 * | 契约 | JSON |
 * | --- | --- |
 * | `integer` + `int64` | 十进制字符串（19 位编号过 `number` 会丢精度） |
 * | `integer` + `int32` | 数字 |
 * | `string` + `date-time` | `yyyy-MM-dd HH:mm:ss` |
 * | `boolean` | `true` / `false`（sql.js 交 0/1） |
 * | `array` / `object` 且是真列 | 原值（`jsonb` 驱动已解析；SQLite 给字符串，就地解析） |
 * | 其余 | 原值（`null` → 键缺席） |
 */
export function cellOf(property: ContractProperty, dataType: string, value: unknown): unknown {
  if (value === null || value === undefined) {
    return ABSENT
  }
  if (property.format === 'int64') {
    return String(value)
  }
  if (property.format === 'int32') {
    const number = Number(value)
    return Number.isFinite(number) ? Math.trunc(number) : ABSENT
  }
  if (property.format === 'date-time') {
    return dateTimeText(value) ?? ABSENT
  }
  if (property.type === 'boolean') {
    return boolOf(value)
  }
  if (property.type === 'array' || property.type === 'object') {
    return structuredOf(value)
  }
  if (dataType.toLowerCase() === 'bigint') {
    // 契约说 `string`（或没给 format），但库里那一列是编号：仍走字符串，
    // 否则 19 位数字过一遍 `number` 就丢了。
    return String(value)
  }
  return value
}

/**
 * 「这个键不该出现」的哨兵。
 *
 * 不能用 `undefined`：`assign()` 已经在写对象，而 `undefined` 进 JSON 会变成
 * `null`（`JSON.stringify` 的语义）—— 那就正好是我们要避免的形状。
 */
const ABSENT: unique symbol = Symbol('system-contract-crud.absent')

function assign(target: Record<string, unknown>, name: string, value: unknown): void {
  if (value === ABSENT) return
  target[name] = value
}

/** `boolean` 列的三种历史形状：PG 给布尔、sql.js 给 0/1、旧夹具给 `'t'` / `'f'`。 */
export function boolOf(value: unknown): boolean | typeof ABSENT {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (value === 't' || value === 'true' || value === '1') return true
  if (value === 'f' || value === 'false' || value === '0') return false
  return ABSENT
}

/**
 * `jsonb` / JSON 文本 → 结构化值。
 *
 * PostgreSQL 的驱动已经把 `jsonb` 解析成对象；sql.js 交回的是**原文**。解析失败
 * 时**回原值**而不是抛错：这一列在库里是 `text` 时（`iotProtcol.config`），
 * 原文就是它该被交出去的东西。
 */
export function structuredOf(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (!(text.startsWith('[') || text.startsWith('{'))) return value
  try {
    // **不能**用 `JSON.parse`：见 `asJsonObject` 的注释 —— `jsonb` 列走
    // `readAs: 'text'`，原文里的 19 位整数一过朴素解析就换了一个数。
    return parseJsonPreservingNumbers(text)
  } catch {
    return value
  }
}

/** 供 `contract-read.ts` 复用：一行里某个属性的原始值。 */
export function rawOf(row: Row, property: string): unknown {
  return row[property]
}

/**
 * 显式 `undefined` → 键缺席的小工具再导出。
 *
 * `optional()` 来自 `system-api`，本包不重新实现（那份的映射类型是为了避开
 * `TS2590`，自己抄一遍会撞同一个坑）。
 */
export { optional, optionalInt }
