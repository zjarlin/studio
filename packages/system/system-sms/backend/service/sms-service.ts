/**
 * `SmsService` —— **短信发送**与**启用渠道清单**，Kotlin `SmsService.kt` 的同构翻译。
 *
 * 这个类只做两件事，别的一律不做：
 *
 * | 方法 | Kotlin | 谁调 |
 * | --- | --- | --- |
 * | {@link findEnabledChannels} | `SmsService.findEnabledChannels()` | 渠道 Controller 的两条手写读 |
 * | {@link send} | `SmsService.send()` | `POST /system/sms-template/send-sms` |
 *
 * 三个模型的 CRUD 在 `SmsReadService` / `SmsWriteService` 里 —— 这里不碰它们，
 * 因为 Kotlin 侧也是同一个分工（`PersistentCrudOperations` 与 `SmsService` 是两条路）。
 *
 * ## 为什么没有 `SmsChannelService` 这一层
 *
 * Kotlin 的 `SmsService` 构造参数里有 `channelService: SmsChannelService`，但只用来
 * 拿 `createResponseFetcher(SmsChannel)` 造一个投影 fetcher（`allScalarFields()` 减去
 * 契约的 `excludePaths`）。TS 侧的等价物就是读侧的 `CHANNEL_PROPERTIES` 常量，
 * 于是这里直接注入 `SmsReadService` 转调 —— 两条路径落到**同一份**实现，也就不存在
 * 「`/simple-list` 与 `/page` 的渠道形状会不会漂」这个问题。
 *
 * ## `send()` 的每一处判据都是实测出来的
 *
 * ### 一、校验顺序（`m5.py` / `m10.py`）
 *
 * | 顺序 | 判据 | 失败 |
 * | --- | --- | --- |
 * | 1 | `templateCode` 非空白 | 400 `模板编码不能为空` |
 * | 2 | `mobile` 非空白 | 400 `手机号不能为空` |
 * | 3 | 按 `code` 查模板 | 业务码 `1002012000 短信模板不存在` |
 * | 4 | `templateParams` 已加载 | 500（JVM `UnloadedException`） |
 * | 5 | 渲染内容（值为 `null` 时炸） | 500（JVM `NullPointerException`） |
 * | 6 | `userId` 已加载 | 500 |
 * | 7 | `userType` 已加载 | 500 |
 *
 * 第 3 步在 4/5/6/7 之前：`templateCode=nope` + 缺 `templateParams` 回的是
 * **业务码**而不是 500（`m5.py` 第 4 行）。把「必填校验」全部前置的写法会让这条
 * 变成 500 —— 顺序是可见行为。
 *
 * 4/6/7 的 500 是 Jimmer 的 `UnloadedException`：`SmsLog` 草稿上 `templateParams` /
 * `userId` / `userType` 是**非空属性**（`Map<String,String>` 与两个 `Long`/`Int`，
 * 没有 `?`），没提交就读会抛。TS 侧照抄成 500（不是 400）—— 这三条不是客户端
 * 参数错，是服务端拿不到值；归成 400 会让「前端漏传」与「参数格式错」在监控里
 * 混成一类。台账记为**有意保留**（文案归一成中文 500）。
 *
 * ### 二、`mobile` 会被 trim，但 `templateCode` 不会留下空白（`m3.py`）
 *
 * `by ... .trim().takeIf { isNotEmpty }` 之后的值**才**参与后续：`"  139…  "` 落库是
 * `139…`（没有前后空白）。`templateCode` 同一条（`"  test_01  "` 能查到模板）。
 *
 * ### 三、`render()` 两种占位符都换（`m3.py`）
 *
 * `content.replace("{$key}", v).replace("\${$key}", v)`：`A{x}B{y}C${x}D` 在
 * `{x:"XX", y:"YY"}` 下得到 `AXXBYYC$XXD` —— 注意 `${x}` 被替换成 `$` + `XX`，
 * 因为先换的 `{x}` 把 `${x}` 里的花括号部分吃掉了一半。这是 Kotlin 的**净效果**，
 * 照抄 `String.replace` 的先后顺序，不要「先换 `${}` 再换 `{}`」（那会得到 `AXXBYYCXXD`，
 * 少一个 `$`）。
 *
 * ### 四、模板查不到 / 重复 code 取哪一行（`m3.py`）
 *
 * `findTemplate()` 是 `firstOrNull()` 且**没有 ORDER BY**，所以同一个 `code` 有多行时
 * 取哪一行由数据库给（实测两次都取到先插入的那行，但那是 PG 的堆顺序，不是契约）。
 * 这里照抄「不排序 + 取第一行」——补一个 `ORDER BY id` 会让「同一请求两端同结果」
 * 在某些库上反而更不稳（Kotlin 那边就是没排序）。
 *
 * ### 五、日志行只有这 21 个值，**请求体里的其他键一律不采信**
 *
 * `m4.py` / `m10.py` 实测：请求体里给 `sendStatus: 20` / `channelId: 7` /
 * `templateId: 19` / `apiSendCode: "X"` / `createTime` / `creator: {"id": 5}`，落库的
 * 仍然是 `sendStatus=10`、`channelId=模板的渠道`、`templateId=模板 id`、
 * `apiSendCode="OK"`、`createTime=now`、`creator=NULL`。Kotlin 侧是**新建草稿**再保存，
 * 提交的实体只被读三个字段（`templateCode` / `mobile` / `templateParams` / `userId` /
 * `userType`），其余全靠赋值覆盖。
 *
 * 但请求体的**形状**仍然要校验（Jackson 整实体反序列化在前）：`m7.py` 逐个键实测
 * ——`updater: 1`、`mobile: []`、`templateParams: "x"`、`channel: 1`、`id: "abc"`、
 * `sendTime: "abc"` 全是 400，即使它们最终不入库。所以 {@link parseSendBody} 读
 * **整份** `SmsLog` 的键（21 个标量 + 2 个集合 + 2 个关联 + 审计 4 个），只是把
 * 结果丢掉 —— 校验跑过就行。
 *
 * `tenantId` / `deleted` / 任意未知键**不在**实体上：`m7.py` 实测 `tenantId: "abc"`
 * 与 `noSuchKey: "abc"` 都不报错。
 *
 * ### 六、关联内层 `id` 的宽容度与写侧**不同**（`m10.py`）
 *
 * `channel: {"id": "  "}` / `{"id": "null"}` / `{"id": ""}` / `{"foo": 1}` 在 `send-sms`
 * 上全是 **200**（值读成 `null`），而写侧 `legacyBodyRef` 对同样的输入抛 500。
 * 差别来自 Jimmer：`send-sms` 用的草稿只在 `channel` 上赋了 `template.channel?.let { … }`，
 * 提交的那个 `channel` 从来不被读，于是反序列化后的草稿里那个 `AssociationId` 是
 * 「未解析」状态、不触发 `legacyBodyRef` 里那条「必须能构造出目标实体」的检查。
 *
 * 所以这里对关联只做**形状**校验（必须是对象，不能是数字/数组/字符串），内层 `id`
 * 允许任何值 —— 与 `legacyBodyRef` 的严格版分开，因为两者在 JVM 上本来就不同。
 */
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import { GRM_DB } from '@zjarlin/grm-db/backend'
import { saveModelOnSession } from '@zjarlin/ts-grm-ext/backend'
import {
  businessError,
  currentTimestamp,
  legacyBodyDateTime,
  legacyBodyId,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyText,
  legacyIdGenerator,
  type LowcodeContractResolver,
} from '@zjarlin/system-api/backend'
import { inject, Single, unmanaged } from '@zjarlin/cordis-ext/backend'
import {
  SMS_LOG_MODEL,
  SMS_RECEIVE_STATUS_INIT,
  SMS_SEND_STATUS_SUCCESS,
  SMS_TEMPLATE_MODEL,
  SMS_TEMPLATE_NOT_EXISTS,
  type SmsDbConnection,
} from '../contract.ts'
import type { SmsChannelView } from '../model/sms-channel-model.ts'
import { SmsReadService } from './sms-read.ts'

/**
 * `findTemplate()` 的投影：`allScalarFields()` + `channel { allScalarFields() }`。
 *
 * 与读侧的 `TEMPLATE_PROPERTIES` 不同，这里**不需要** `params` / `remark` 之外的
 * 展示列，但也不需要刻意收窄 —— `SMS_TEMPLATE_SEND_PROPERTIES` 只取 `send()` 真正用到的
 * 那些（`id` / `code` / `type` / `content` / `apiTemplateId` / `channelId` /
 * `channelCode`），省掉一次 `params` 的 JSON 解析。
 *
 * 渠道那一段取 `code` / `id` 两个：`channel.code` 要落进 `channelCode`，
 * `channel.id` 要落进 `channelId`（但**只有**模板自带 `channelId` 与关联查出
 * 渠道同时成立时才有值 —— 见 {@link SmsService.send} 第 5 步）。
 */
const SEND_TEMPLATE_PROPERTIES: readonly string[] = [
  'id', 'code', 'type', 'content', 'apiTemplateId', 'channelId',
]

/** 渠道 `id` / `code`：`send()` 只用这两个。 */
const SEND_CHANNEL_PROPERTIES: readonly string[] = ['id', 'code']

/** `SmsLog` 的全部实体键（`m7.py` 逐键实测「形状错 → 400」的那份清单）。 */
const SMS_LOG_TEXT_KEYS: readonly string[] = [
  'apiReceiveCode', 'apiReceiveMsg', 'apiRequestId', 'apiSendCode', 'apiSendMsg', 'apiSerialNo',
  'apiTemplateId', 'channelCode', 'mobile', 'templateCode', 'templateContent',
]
const SMS_LOG_INT_KEYS: readonly string[] = [
  'receiveStatus', 'sendStatus', 'templateType', 'userType',
]
const SMS_LOG_LONG_KEYS: readonly string[] = ['userId']
const SMS_LOG_DATETIME_KEYS: readonly string[] = ['receiveTime', 'sendTime']

/** `send()` 真正采信的五个提交值（其余只校验形状）。 */
interface SendCommand {
  /** `trim()` 之后的值；空串已经在 {@link required} 里炸掉。 */
  readonly templateCode: string
  readonly mobile: string
  readonly templateParams: ReadonlyMap<string, string | null> | undefined
  readonly userId: string | undefined
  readonly userType: number | undefined
}

/**
 * 短信发送与启用渠道清单。
 *
 * `@Single` 以**类自身**为 token（与 `SmsReadService` / `SmsWriteService` 同一处置，
 * 理由见 `sms-read.ts` 的类注释）。
 */
@Single()
export class SmsService {
  constructor(
    @inject(GRM_DB) private readonly db: SmsDbConnection,
    @inject(SmsReadService) private readonly read: SmsReadService,
  ) {}

  /**
   * `SmsService.findEnabledChannels()`：`status = 1`、`id ASC`、读响应投影。
   *
   * 转调 {@link SmsReadService.findEnabledChannels} 而不是自己写一遍
   * （理由见文件头「为什么没有 `SmsChannelService` 这一层」）。
   * 两条手写路由都指向这里，且**完全不读查询参数**（`r1.py`）。
   */
  async findEnabledChannels(): Promise<readonly SmsChannelView[]> {
    return await this.read.findEnabledChannels()
  }

  /**
   * `POST /system/sms-template/send-sms`：写一条发送日志，回日志 id（字符串）。
   *
   * 返回值是 `Long` → JSON 里是**字符串**（19 位编号过 `number` 会丢精度），
   * 与 `m1.py` 实测的 `"data": "2125470646931247104"` 一致。
   */
  async send(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<string> {
    const command = parseSendBody(body)
    // 外层 `transaction { … }`：查询模板与 INSERT 日志在同一条连接上。
    // 单条 INSERT 本来不需要事务，但它与 Kotlin 的那层边界逐条对上，
    // 而且 `saveModelOnSession` 的语义就是「给我一个会话」。
    return await this.db.transaction(async (session) => {
      const templateCode = required(command.templateCode, '模板编码不能为空')
      const mobile = required(command.mobile, '手机号不能为空')
      const template = await this.findTemplate(templateCode)
      if (template === undefined) {
        throw businessError(SMS_TEMPLATE_NOT_EXISTS, '短信模板不存在')
      }
      // 顺序：templateParams → 渲染 → userId → userType（`m10.py` 逐条实测）。
      const parameters = requiredParameters(command.templateParams)
      const content = render(template.content, parameters)
      const userId = requiredValue(command.userId, 'userId')
      const userType = requiredValue(command.userType, 'userType')
      // 渠道是**第二跳**：模板的 `channel_id` 非空时才查，且查不到就整块省掉。
      const channel = await this.findChannel(template.channelId)
      const now = currentTimestamp()
      const id = legacyIdGenerator.next()
      const save = saveModelOnSession(this.db, session)
      await save(this.db.modelNamed(SMS_LOG_MODEL), {
        id,
        createTime: now,
        updateTime: now,
        // `updater` / `creator` 都不写：Kotlin 侧 `SmsLog { … }` 草稿里从来没赋过这两个，
        // `save` 之后 `creator` 是 NULL（`m4.py` 那批行的 `creator` 列全是 NULL）。
        channelId: channel?.id ?? null,
        channelCode: channel?.code ?? null,
        templateId: template.id,
        templateCode: template.code,
        templateType: template.type,
        templateContent: content,
        // 落库文本：两种方言都收 JSON 字面量（PG 的 `jsonb` 自己 cast、sqlite 是 TEXT）。
        templateParams: JSON.stringify(parameters),
        apiTemplateId: template.apiTemplateId ?? null,
        mobile,
        userId,
        userType,
        sendStatus: SMS_SEND_STATUS_SUCCESS,
        sendTime: now,
        apiSendCode: 'OK',
        apiSendMsg: '仅记录发送日志',
        apiRequestId: crypto.randomUUID(),
        apiSerialNo: null,
        receiveStatus: SMS_RECEIVE_STATUS_INIT,
        receiveTime: null,
        apiReceiveCode: null,
        apiReceiveMsg: null,
      }, { root: 'INSERT' })
      return id
    })
  }

  /**
   * 同 {@link send}，但**模板不存在时回 `null` 而不是抛业务码**。
   *
   * 给 `SmsCodeStore` 用（Kotlin 的 `sendIfTemplateExistsInCurrentTransaction`）：
   * 验证码已经落库，短信模板缺了不该让整个发码请求回滚 —— 失败的那条路径是
   * 「日志没写、验证码还在」，与 Kotlin 逐字一致。
   *
   * `context` 参数**故意没有**：Kotlin 那边 `SmsLog` 草稿也不带审计用户，
   * 写进去的 `creator` / `updater` 都是 NULL。`SmsCodeStore` 的调用方是匿名端点，
   * 那里本来也没有登录主体。
   */
  async sendIfTemplateExistsInSession(
    session: Parameters<Parameters<SmsDbConnection['transaction']>[0]>[0],
    command: SendCommandInput,
  ): Promise<string | null> {
    const templateCode = required(command.templateCode, '模板编码不能为空')
    const mobile = required(command.mobile, '手机号不能为空')
    const template = await this.findTemplate(templateCode)
    if (template === undefined) {
      return null
    }
    // `SmsCodeStore` 传的是普通对象，`null` 与缺键在这里同义（都是 500 那一路）：
    // 归一成 `undefined` 让下面三条判据只有一套。
    const parameters = requiredParameters(command.templateParams ?? undefined)
    const content = render(template.content, parameters)
    const userId = requiredValue(command.userId ?? undefined, 'userId')
    const userType = requiredValue(command.userType ?? undefined, 'userType')
    const channel = await this.findChannel(template.channelId)
    const now = currentTimestamp()
    const id = legacyIdGenerator.next()
    const save = saveModelOnSession(this.db, session)
    await save(this.db.modelNamed(SMS_LOG_MODEL), {
      id,
      createTime: now,
      updateTime: now,
      channelId: channel?.id ?? null,
      channelCode: channel?.code ?? null,
      templateId: template.id,
      templateCode: template.code,
      templateType: template.type,
      templateContent: content,
      templateParams: JSON.stringify(parameters),
      apiTemplateId: template.apiTemplateId ?? null,
      mobile,
      userId,
      userType,
      sendStatus: SMS_SEND_STATUS_SUCCESS,
      sendTime: now,
      apiSendCode: 'OK',
      apiSendMsg: '仅记录发送日志',
      apiRequestId: crypto.randomUUID(),
      apiSerialNo: null,
      receiveStatus: SMS_RECEIVE_STATUS_INIT,
    }, { root: 'INSERT' })
    return id
  }

  /** `findTemplate()`：`code` 等值、**无 ORDER BY**、取第一行（`m3.py` 见文件头第四节）。 */
  private async findTemplate(code: string): Promise<SendTemplate | undefined> {
    const rows = await this.db
      .queries<TemplateRow>(SMS_TEMPLATE_MODEL, SEND_TEMPLATE_PROPERTIES)
      .list({ filters: [{ kind: 'equals', property: 'code', value: code }] })
    const [row] = rows
    if (row === undefined) {
      return undefined
    }
    // `id` / `channelId` 走 `textOf()`：19 位编号由描述符 cast 成文本（两种方言一致），
    // 但 sqlite 的 `INTEGER` 主键也可能交回 number —— 统一 `String()` 一遍。
    return {
      id: String(row.id),
      code: String(row.code),
      type: Number(row.type),
      content: String(row.content),
      apiTemplateId: textOf(row.apiTemplateId),
      channelId: textOf(row.channelId),
    }
  }

  /**
   * 模板自带 `channel_id` → 渠道行。
   *
   * `channel_id` 为 `null` 时**不查库**：Kotlin 侧 `template.channel?.let` 对 null
   * 直接短路。库里没有外键约束（`ForeignKeyType.FAKE`），所以查不到是常态 ——
   * 悬挂外键时 `channelId` / `channelCode` 都落 NULL（`m2.py` 的 T1 行：
   * `channel_id=999999` 的模板发出去，日志的 `channel_id` / `channel_code` 都是空）。
   */
  private async findChannel(id: string | null): Promise<SendChannel | undefined> {
    if (id === null) {
      return undefined
    }
    const rows = await this.db
      .queries<ChannelRow>(SMS_CHANNEL_MODEL_FOR_SEND, SEND_CHANNEL_PROPERTIES)
      .list({ filters: [{ kind: 'equals', property: 'id', value: id }] })
    const [row] = rows
    return row === undefined ? undefined : { id: String(row.id), code: String(row.code) }
  }
}

/** {@link SmsService.sendIfTemplateExistsInSession} 的入参（`SmsCodeStore` 给的那五个）。 */
export interface SendCommandInput {
  readonly templateCode: string | null | undefined
  readonly mobile: string | null | undefined
  readonly templateParams?: Readonly<Record<string, string | null>> | null
  readonly userId?: string | null
  readonly userType?: number | null
}

/** `db.queries()` 交回的一行模板（投影顺序即 `SEND_TEMPLATE_PROPERTIES`）；值全是 `unknown`。 */
interface TemplateRow {
  readonly id: unknown
  readonly code: unknown
  readonly type: unknown
  readonly content: unknown
  readonly apiTemplateId: unknown
  readonly channelId: unknown
}

/** `findTemplate()` 归一到协议值之后的模板：`send()` 只认这几个字段。 */
interface SendTemplate {
  readonly id: string
  readonly code: string
  readonly type: number
  readonly content: string
  readonly apiTemplateId: string | null
  readonly channelId: string | null
}

/** `db.queries()` 交回的一行渠道；值全是 `unknown`。 */
interface ChannelRow {
  readonly id: unknown
  readonly code: unknown
}

/** `findChannel()` 归一之后：只要 `id` / `code` 两个字符串。 */
interface SendChannel {
  readonly id: string
  readonly code: string
}

/** 可空文本列的归一：`null` / `undefined` 保持 `null`，其余 `String()` 一遍。 */
function textOf(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

/**
 * Kotlin `String?.required("…")`：`trim()` 后非空，否则 400。
 *
 * `null` / 缺键 / 空串 / 全空白都是同一个 400（`m4.py` 逐条实测：
 * `templateCode: null` 与 `""` 都回 `模板编码不能为空`）。
 */
function required(value: string | null | undefined, message: string): string {
  const trimmed = value?.trim()
  if (trimmed === undefined || trimmed.length === 0) {
    throw platformError('validation', message)
  }
  return trimmed
}

/**
 * `Map<String,String>?` 的**非空属性**判据：`templateParams` 没给就是 500。
 *
 * JVM 上是 `UnloadedException`（`m10.py`：`UnloadedException: … SmsLog.templateParams`）。
 * 文案归一成中文 500 —— 本仓既有纪律是未知异常不透 `error.message`
 * （`legacy-app.ts` 的 `normalizeError()`），所以这里只造一个普通 `Error`。
 */
function requiredParameters(
  value: ReadonlyMap<string, string | null> | Readonly<Record<string, string | null>> | undefined,
): Readonly<Record<string, string | null>> {
  if (value === undefined) {
    throw new Error('短信日志缺少 templateParams，无法渲染模板内容')
  }
  const entries = value instanceof Map ? [...value.entries()] : Object.entries(value)
  const record: Record<string, string | null> = {}
  for (const [key, element] of entries) {
    record[key] = element
  }
  return record
}

/** `userId` / `userType` 的**非空属性**判据（同上，两条都是 500）。 */
function requiredValue(value: string | number | undefined, name: string): string | number {
  if (value === undefined) {
    throw new Error(`短信日志缺少 ${name}，无法落库`)
  }
  return value
}

/**
 * `content.render(parameters)`：`{key}` 与 `${key}` 都换，**顺序照抄**。
 *
 * Kotlin 是 `parameters.entries.fold(this) { content, (key, value) ->
 * content.replace("{$key}", value).replace("\${$key}", value) }` ——
 * 每个键先换 `{k}` 再换 `${k}`，且是在**上一步的结果**上继续。
 *
 * 两条实测结论（`m3.py`）：
 *
 * 1. `A{x}B{y}C${x}D` + `{x:"XX", y:"YY"}` → `AXXBYYC$XXD`。先换 `{x}` 时
 *    `${x}` 里的 `{x}` 一并被换成 `XX`，只剩前面的 `$`；随后换 `${x}` 已经
 *    没有这个子串了。把两条顺序对调会得到 `AXXBYYCXXD`（少一个 `$`）。
 * 2. 参数值里带 `$&` / `$1` 这类**替换模板**时，Kotlin 的 `String.replace` 是字面量
 *    替换（`Regex` 那条才解释 `$`），TS 的 `String.prototype.replaceAll(string, …)`
 *    同样是字面量 —— 但**必须**用 `replaceAll` 而不是 `replace`：后者只换第一处，
 *    而 Kotlin 的 `String.replace` 换全部。
 */
function render(content: string, parameters: Readonly<Record<string, string | null>>): string {
  let rendered = content
  for (const [key, value] of Object.entries(parameters)) {
    // 值是 `null` 时 Kotlin 直接 NPE（`m10.py`：`{code: null}` → 500 NPE）。
    // 这里照抄成抛错，而不是 `String(null)` —— 后者会把一串 `null` 写进短信正文。
    if (value === null) {
      throw new Error(`短信模板参数 ${key} 为 null，无法渲染内容`)
    }
    rendered = rendered.replaceAll(`{${key}}`, value).replaceAll('${' + key + '}', value)
  }
  return rendered
}

/** `send()` 的请求体 → {@link SendCommand}。只采信五个值，其余键只校验形状。 */
function parseSendBody(body: Readonly<Record<string, unknown>>): SendCommand {
  // 形状校验先跑完（Jackson 是先反序列化整个实体再进业务）：
  // `m6.py` 实测「模板不存在 + `userId: "abc"`」回的是 400 而不是业务码。
  for (const key of SMS_LOG_TEXT_KEYS) {
    legacyBodyText(body, key)
  }
  for (const key of SMS_LOG_INT_KEYS) {
    legacyBodyInt(body, key)
  }
  for (const key of SMS_LOG_LONG_KEYS) {
    legacyBodyLong(body, key)
  }
  for (const key of SMS_LOG_DATETIME_KEYS) {
    legacyBodyDateTime(body, key)
  }
  legacyBodyId(body.id, 'id')
  legacyBodyDateTime(body, 'createTime')
  legacyBodyDateTime(body, 'updateTime')
  // 四个关联（`channel` / `template` / `updater` / `creator`）与两个 id 视图。
  // 关联的判据**不是** `legacyBodyRef`（那个对内层 `id` 严格，见文件头第六节），
  // 这里只要求「是对象或 null」。
  for (const key of ['channel', 'template', 'updater', 'creator']) {
    looseAssociationOf(body, key)
  }
  for (const key of ['channelId', 'templateId', 'updaterId', 'creatorId']) {
    legacyBodyLong(body, key)
  }
  return {
    templateCode: legacyBodyText(body, 'templateCode') ?? '',
    mobile: legacyBodyText(body, 'mobile') ?? '',
    templateParams: templateParamsOf(body),
    userId: legacyBodyLong(body, 'userId') ?? undefined,
    userType: legacyBodyInt(body, 'userType') ?? undefined,
  }
}

/**
 * 关联键的**宽松**形状判据：只要求「是对象或 `null`」。
 *
 * `channel: 1` / `channel: "x"` / `template: []` 是 400（Jackson 读不成对象），
 * 而内层 `id` 给什么都行（`m10.py`：`{"id": "  "}` / `{"id": "null"}` / `{"foo": 1}`
 * 全是 200）。这与写侧的 `legacyBodyRef` 不同 —— 理由见文件头第六节。
 */
function looseAssociationOf(body: Readonly<Record<string, unknown>>, key: string): void {
  if (!Object.hasOwn(body, key)) {
    return
  }
  const raw = body[key]
  if (raw === null) {
    return
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
}

/**
 * `templateParams` → `Map<String,String|null>`（保留 `null` 值，见 {@link render}）。
 *
 * 缺键回 `undefined`（→ 500，见 {@link requiredParameters}）；`null` 回 `undefined`
 * 也走同一条路（`m4.py`：`templateParams: null` 回 200 —— 因为 Jimmer 把
 * `Map` 属性的显式 `null` 折成「未加载」再被 `orEmpty()` 吃掉 … 不对：
 * `m4.py` 那条是 **200**，落库 `template_params = {}`）。
 *
 * 所以这里 `null` 要回**空 map** 而不是 `undefined`：`orEmpty()` 的净效果就是
 * 「null → 空 map」，而缺键是 `UnloadedException`。两者在 JVM 上不同，照抄。
 *
 * 形状：Jackson 只收真对象（`"x"` / `[]` / `1` / `true` 都是 400，`m9.py`），
 * 值按 `String` 转（`m2.py`：`{code:123}` 落库 `{"code":"123"}`）。
 */
function templateParamsOf(
  body: Readonly<Record<string, unknown>>,
): ReadonlyMap<string, string | null> | undefined {
  if (!Object.hasOwn(body, 'templateParams')) {
    return undefined
  }
  const raw = body.templateParams
  if (raw === null) {
    // `null` 在 JVM 上被 `orEmpty()` 吃成空 map（`m4.py` 第 1 条 200 + 落库 `{}`）。
    return new Map()
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
  const values = new Map<string, string | null>()
  for (const [name, element] of Object.entries(raw as Record<string, unknown>)) {
    if (element === null) {
      values.set(name, null)
    } else if (typeof element === 'string') {
      values.set(name, element)
    } else if (typeof element === 'number' || typeof element === 'boolean') {
      values.set(name, String(element))
    } else {
      throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
    }
  }
  return values
}

/** `SMS_CHANNEL_MODEL` 的别名：`send()` 里渠道是第二跳，用独立常量强调「只读两列」。 */
const SMS_CHANNEL_MODEL_FOR_SEND = 'SmsChannel'
