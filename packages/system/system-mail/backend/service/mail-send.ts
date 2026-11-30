/**
 * `POST /system/mail-template/send-mail`：按模板与收件人**创建一条测试发送记录**。
 *
 * 名字里有 "send"，但它**不发信**：Kotlin 的实现只往 `system_mail_log` 插一行
 * `send_status = MAIL_SEND_SUCCESS` 的记录（真正发信是另一个异步任务）。所以这里
 * 也一行不发，回的是新记录的 id。
 *
 * ## 七步，顺序是可见行为（逐条实测，`:48095`）
 *
 * ```text
 * 1. templateCode = request.templateCode.requiredTrim("模板编码不能为空")
 * 2. template = 按 code 查（fetch account）→ singleOrNull() ?: 1002000999 邮件模板不存在
 * 3. account = template.account
 * 4. recipients = (mails ?? []) + [mail.trim() if 非空] → distinct()
 * 5. recipients 为空 → 1002000999 收件邮箱不能为空
 * 6. params = templateParams.mapValues { it?.toString() ?: "" }
 * 7. insert system_mail_log
 * ```
 *
 * 五处「顺序错了结果就变了」：
 *
 * | 顺序 | 反例 |
 * | --- | --- |
 * | 模板先于收件人 | `{"templateCode":"nope","mails":[]}` 报「模板不存在」而不是「收件邮箱不能为空」 |
 * | `mails` 在前、`mail` 在后 | `{"mail":"a","mails":["x"]}` 拼出 `["x","a"]`（distinct 保首次） |
 * | `singleOrNull()` 而不是 `firstOrNull()` | 同一 `code` **两行**时回「模板不存在」（实测，两行都插过） |
 * | `templateCode` 先校验 | `{}` 报「模板编码不能为空」，而不是 body shape |
 * | 描述/收件人**不 trim** | `{"mails":["  pad  "],"mail":"  z@w.com  "}` 落库 `["  pad  ", "z@w.com"]` —— **注意 `mail` 那个 trim 了、`mails` 那些没 trim** |
 *
 * ## `mails` 与 `mail` 的不对称（实测）
 *
 * Kotlin 是 `request.mails.orEmpty() + listOfNotNull(request.mail.optionalTrim())`：
 * 数组元素**原样**进列表，单个 `mail` 走 `optionalTrim()`（trim 后为空就当没给）。
 * 所以 `["  pad  "]` 落库保留空白，而 `"  z@w.com  "` 落库是 `z@w.com`。
 * 这条不对称照抄 —— 「顺手统一 trim」会让前者的落库值变化。
 *
 * ## 三个「容器即 400」（Jackson 的反序列化器口径）
 *
 * | 字段 | 字符串 | 数字/布尔 | `null` | 容器 |
 * | --- | --- | --- | --- | --- |
 * | `templateCode` | 用它 | 转文本去查 | 400 模板编码不能为空 | 400 body shape |
 * | `mails` | 400 body shape | — | 当没给 | 元素是数组/对象 → 400 body shape |
 * | `mail` | trim 后用 | 转文本 | 当没给 | 400 body shape |
 * | `templateParams` | 400 body shape | 400 body shape | 当没给 | 元素任意（见 `templateParamsOf`） |
 *
 * ## 落库的 20 列（实测 id ≥ 2127290000000000000 那一批）
 *
 * | 列 | 值 |
 * | --- | --- |
 * | `id` | `legacyIdGenerator.next()`（雪花号，与 JVM 的位域不同但同一列语义） |
 * | `create_time` / `update_time` | 应用时钟（同一份文本，差 0） |
 * | `to_mails` | `JSON.stringify(recipients)` |
 * | `cc_mails` / `bcc_mails` | `'[]'`（请求里的 `ccMails` / `bccMails` **被忽略**） |
 * | `account_id` | 模板的 `account_id`（NULL 时 NULL） |
 * | `from_mail` | 模板的 `account.mail`（`account_id` 为 NULL 时 NULL） |
 * | `template_id` | 模板 id |
 * | `send_status` | `10`（`MAIL_SEND_SUCCESS`） |
 * | `send_time` | 应用时钟**单独取一次**（JVM 上比 `create_time` 早约 0.19ms） |
 * | `send_message_id` | `mail-<uuid v4>` |
 * | `send_exception` | NULL |
 * | `content` / `title` | 渲染后 |
 * | `params` | `templateParams` 的 JSON 文本（无则 `{}`） |
 * | `user_id` | 当前用户 |
 * | `user_type` | **`1`**（`ADMIN_USER_TYPE`；注意 principal 的 `userType` 是 `2`，两者不同） |
 * | `creator` / `updater` | 当前用户 |
 *
 * ## 五条与 JVM 不完全相同的处置（都记在台账）
 *
 * 1. **`id` 的位域不同**：TS 用自己的 52 位生成器（见 `system-api` 的 `legacy-ids.ts`）。
 *    库里同列同语义，前端当不透明字符串。
 * 2. **`send_time` 与 `create_time` 的微秒差**：JVM 是 `LocalDateTime.now()` 两次调用，
 *    差 1-200µs；TS 侧时钟文本截到秒，两者**相同**。
 * 3. **`params` 的列类型**：JVM 的 `Map<String,String>` 经 Jimmer 的 `@Serialized` 写成
 *    JSON 对象；这里直接写同一份 JSON 文本。
 * 4. **不校验模板 `status`**：JVM 的这条写操作只按 `code` 查，不看 `status = 1`
 *    （`findEnabledTemplates` 才看）。照抄。
 * 5. **没有事务**：JVM 是 `transaction { }` 包住「查模板 + 插日志」。这里也只有两条
 *    语句，且插入是单条 —— 包一层 `transaction` 的唯一效果是多一次 `BEGIN/COMMIT`。
 *    照抄语义靠「查到的模板与写进去的日志之间没有第三条写」这条事实。
 */
import { platformError, userIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  businessError,
  currentTimestamp,
  legacyIdGenerator,
  requireBodyText,
  type ContractOperationDb,
  type ContractOperationHandler,
} from '@zjarlin/system-api/backend'
import type { TableFilter } from '@zjarlin/grm-db/backend'
import '../model/mail-model.ts'
import type { MailLogId } from '../model/mail-model.ts'
import { javaStringOf, renderMailTemplate } from './mail-template-render.ts'

const TEMPLATE = 'MailTemplateRecord'
const ACCOUNT = 'MailAccountRecord'
const LOG = 'MailLogRecord'

/** Kotlin `MailConstants.COMMON_BUSINESS_ERROR`（模板不存在与收件人为空共用同一个码）。 */
const COMMON_BUSINESS_ERROR = 1_002_000_999

/** Kotlin `MailConstants.MAIL_SEND_SUCCESS`。 */
const MAIL_SEND_SUCCESS = 10

/**
 * Kotlin `MailConstants.ADMIN_USER_TYPE`。
 *
 * **`1`，不是 principal 的 `userType`**（那个是 `2`）。两个常量在不同包里同名叫
 * `ADMIN_USER_TYPE`、值不同，这是 Kotlin 侧的历史包袱；落库列 `user_type` 要的是
 * 邮件域的这个。实测：JVM 落库 `1`。
 */
const ADMIN_USER_TYPE = 1

/** 未登录文案（与 `requireLegacyPrincipal` 同一句）。 */
const NOT_LOGGED_IN = '未登录或令牌已失效'

/** body 形状错误：一条文案，与 CRUD 那族共用（Jackson 反序列化失败的统一出口）。 */
function bodyShapeError(): Error {
  return platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
}

export const createTestMailLog: ContractOperationHandler = async (
  db: ContractOperationDb,
  context: HttpContext,
  body: Readonly<Record<string, unknown>>,
) => {
  const actorId = operationActorOf(context)
  // ① **反序列化阶段**：四个字段的**形状**全部先判完，一个都不留到业务校验之后。
  //
  // 这条顺序是被实测钉住的（`:48095`）。`MailApplicationServiceImpl.createTestMailLog`
  // 的第一句才是 `requiredTrim("模板编码不能为空")`，而 Jackson 读
  // `MailTemplateSendCommand` 比它更早 —— 于是「某个字段形状坏」永远赢过
  // 「模板不存在」与「收件邮箱不能为空」：
  //
  // | 提交 | JVM | 只按业务顺序写会得到 |
  // | --- | --- | --- |
  // | `{"templateCode":"nope","mails":"x"}` | 400 body shape | `1002000999 邮件模板不存在` ← 分叉 |
  // | `{"templateCode":"cd","mails":[],"templateParams":[1]}` | 400 body shape | `收件邮箱不能为空` ← 分叉 |
  // | `{"templateCode":"  ","mails":"a@b.com"}` | 400 body shape | `模板编码不能为空` ← 分叉 |
  // | `{"templateCode":null,"mails":null}` | 400 `模板编码不能为空` | 同一个（对） |
  // | `{"templateCode":"nope","mails":[]}` | `1002000999 邮件模板不存在` | 同一个（对） |
  //
  // 前三行的形状判定都**不在** Kotlin 源码里 —— 它们在 Jackson 里。所以这里也
  // 全部提到业务校验之前，只有 `requiredTrim`（真业务）留在原位置。
  //
  // `templateParams` 虽然是渲染入参，但它的**形状**也是反序列化阶段的一部分：
  // `{"templateParams":[1]}` 在 `{"mails":[]}` 同时给出时仍然是 400 body shape。
  const recipients = recipientsOf(body)
  const params = templateParamsOf(body)
  const templateCode = requireBodyText(body, 'templateCode', '模板编码不能为空')
  // ② 按 code 查模板 + 账号（JVM 是一次 `fetch(account)`，这里两条语句）。
  const template = await findTemplate(db, templateCode)
  if (template === null) {
    throw businessError(COMMON_BUSINESS_ERROR, '邮件模板不存在')
  }
  const account = template.accountId === null ? null : await findAccount(db, template.accountId)
  // ③ 收件人为空（业务校验，在模板之后）。
  if (recipients.length === 0) {
    throw businessError(COMMON_BUSINESS_ERROR, '收件邮箱不能为空')
  }
  // ⑤ 渲染：同一份函数跑两次（标题、正文），与 Kotlin 的 `functionExecutor.invoke` 一致。
  const title = renderMailTemplate(template.title, params)
  const content = renderMailTemplate(template.content, params)
  const createdTime = currentTimestamp()
  // `send_time` **单独取一次**（JVM 上是两次 `LocalDateTime.now()`；这里截到秒后
  // 两个值必然相同，保留两次调用是为了让「将来换成毫秒精度时语义还在」）。
  const sendTime = currentTimestamp()
  const id = legacyIdGenerator.next()
  await db.inserts(LOG).values({
    id,
    createTime: createdTime,
    updateTime: createdTime,
    updater: String(actorId),
    creator: String(actorId),
    userId: String(actorId),
    userType: ADMIN_USER_TYPE,
    toMails: JSON.stringify(recipients),
    ccMails: '[]',
    bccMails: '[]',
    accountId: account === null ? null : String(account.id),
    fromMail: account === null ? null : account.mail,
    templateId: template.id,
    sendStatus: MAIL_SEND_SUCCESS,
    sendTime,
    sendMessageId: `mail-${crypto.randomUUID()}`,
    sendException: null,
    content,
    params: JSON.stringify(params),
    title,
  })
  const view: MailLogId = id
  return view
}

/**
 * 本次调用的用户 id；未登录时 401。
 *
 * 与 `operationActorIdOf` 的差别只有文案来源：这里用本文件的一句常量，
 * 免得为了「未登录」再去 `system-api` 取一遍（那边也有，两者必须同值）。
 */
function operationActorOf(context: HttpContext): number {
  const id = userIdOf(context)
  if (id === null) throw platformError('authentication', NOT_LOGGED_IN)
  return id
}

/**
 * 按 `code` 查模板；**两行及以上一律当不存在**（`singleOrNull()` 的语义）。
 *
 * 这是实测出来的：同一个 `code` 插两行之后，JVM 回 `1002000999 邮件模板不存在`
 * —— 不是「取第一行」也不是 500。写成 `limit: 2` 是为了区分「0 行」与「多行」，
 * 而两者在这条端点上给出**同一句**文案。
 */
async function findTemplate(
  db: Pick<ContractOperationDb, 'pages'>,
  code: string,
): Promise<{
  readonly id: string
  readonly accountId: string | null
  readonly title: string | null
  readonly content: string | null
} | null> {
  const filters: TableFilter[] = [{ kind: 'equals', property: 'code', value: code }]
  // `system_mail_template` 没有 `tenant_id` / `deleted`（见 model 文件头），所以只按 code。
  const page = await db.pages(TEMPLATE).page({
    properties: ['id', 'accountId', 'title', 'content'],
    filters,
    limit: 2,
  })
  if (page.rows.length !== 1) return null
  const row = page.rows[0] as Record<string, unknown>
  return {
    id: textOf(row['id']) ?? '',
    accountId: textOf(row['accountId']) ?? null,
    title: textOf(row['title']) ?? null,
    content: textOf(row['content']) ?? null,
  }
}

/** 按 id 查账号；查不到回 `null`（`account_id` 指向不存在的行时 `from_mail` 是 NULL）。 */
async function findAccount(
  db: Pick<ContractOperationDb, 'pages'>,
  accountId: string,
): Promise<{ readonly id: string; readonly mail: string | null } | null> {
  const page = await db.pages(ACCOUNT).page({
    properties: ['id', 'mail'],
    filters: [{ kind: 'equals', property: 'id', value: accountId }],
    limit: 1,
  })
  const row = page.rows[0] as Record<string, unknown> | undefined
  if (row === undefined) return null
  return { id: textOf(row['id']) ?? accountId, mail: textOf(row['mail']) ?? null }
}

/**
 * 收件人列表：`mails` 的元素**原样**、`mail` 的 trim 后非空才加，然后 `distinct()`。
 *
 * `Set` 保首次出现序（JS 的 `Set` 与 Kotlin 的 `distinct()` 都是这个语义），
 * 所以 `["b","b","a"]` 得 `["b","a"]`。
 */
function recipientsOf(body: Readonly<Record<string, unknown>>): string[] {
  const list: string[] = []
  const mails = body['mails']
  if (mails !== null && mails !== undefined) {
    if (!Array.isArray(mails)) throw bodyShapeError()
    for (const item of mails) {
      if (typeof item === 'string') list.push(item)
      else if (typeof item === 'number' || typeof item === 'boolean') list.push(String(item))
      else throw bodyShapeError()
    }
  }
  const single = body['mail']
  if (single !== null && single !== undefined) {
    let text: string
    if (typeof single === 'string') text = single
    else if (typeof single === 'number' || typeof single === 'boolean') text = String(single)
    else throw bodyShapeError()
    const trimmed = text.trim()
    if (trimmed.length > 0) list.push(trimmed)
  }
  return [...new Set(list)]
}

/**
 * `templateParams`：键名原样、值一律 `javaStringOf`（Jackson 的 `toString` 语义）。
 *
 * 三种输入：缺键 / `null` → `{}`；对象 → 逐值转；其余（数组、字符串、数字、布尔）
 * → 400（Jackson 的 `Map` 反序列化只收对象）。
 *
 * **入参的键序即输出键序**：渲染是逐 key 一轮的，顺序可见（见 `mail-template-render.ts`）。
 * `Object.entries` 保插入序，所以直接遍历即可。
 */
function templateParamsOf(body: Readonly<Record<string, unknown>>): Record<string, string> {
  const raw = body['templateParams']
  if (raw === null || raw === undefined) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) throw bodyShapeError()
  const params: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    params[key] = javaStringOf(value)
  }
  return params
}

/** 库交回的值 → 文本；`null` / `undefined` → `undefined`。 */
function textOf(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  return typeof value === 'string' ? value : String(value)
}
