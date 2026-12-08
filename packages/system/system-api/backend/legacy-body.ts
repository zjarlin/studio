/**
 * 旧协议的**请求体**取值。
 *
 * 与 {@link ./legacy-parameters.ts}（查询串，Ktor 的 `by call.queryParameters`）是
 * 两条不同的解析路径，文案与强制转换规则都不同，不能合并：
 *
 * | 位置 | 谁在解析 | 失败文案 |
 * | --- | --- | --- |
 * | 查询串 | Ktor `ParameterConversionException` | `请求参数 <name> 格式错误` |
 * | 请求体 | Jackson `ContentTransformationException` | `请求体缺失、格式错误或 Content-Type 不受支持` |
 *
 * 同一个坏值（`"abc"`）出现在 `?id=abc` 与 `{"id":"abc"}` 上，JVM 给的文案不同
 * （182 实测）。前端按文案分支，合成一条会让「表单某个字段填错」看起来像
 * 「整个请求体坏了」。
 *
 * ## Jackson 的强制转换是**契约**，不是宽松
 *
 * 182 实测（`/system/role/create`、`/system/role/update` 的 `menus[]`，逐条）：
 *
 * | 提交 | 落库 | 说明 |
 * | --- | --- | --- |
 * | `sort: 1.9` | `1` | `Int` 从浮点**截断**（向零取整） |
 * | `sort: -0.5` | `0` | 同上，不是四舍五入 |
 * | `sort: "5"` / `" 5 "` / `"+5"` | `5` | 字符串能解析就收，自己 trim |
 * | `sort: 2147483648` | — | 400，越 int32 |
 * | `status: true` | — | 400，布尔不转数字（`BooleanDeserializer` 是反方向才有） |
 * | `status: "abc"` | — | 400 |
 * | `remark: 1` | `"1"` | `String` 收数字，转成文本 |
 * | `name: 123` | `"123"` | 同上 |
 * | `name: true` | `"true"` | `String` 也收布尔 |
 * | `name: []` | — | 400，容器不转标量 |
 * | `visible: 1` / `2` / `-1` | `true` | `Boolean` 收**任意非零整数** |
 * | `visible: 0` | `false` | 同上 |
 * | `visible: 1.5` | — | 400，只认整数值 |
 * | `visible: "1"` | — | 400，字符串只认 `true` / `false` |
 *
 * 「截断」这条最容易被写成「拒绝」：TS 侧若把 `1.9` 判成格式错误，同一个
 * Avue 表单在两端的表现就不同 —— 一边静默存成 1，一边弹错。
 *
 * 也**不 trim 字符串**（`String` 列）：Kotlin 的 `loadedString("code")?.trim()` 是业务层
 * （`RoleServiceImpl.validateAndNormalize`）做的，请求体解析层原样保留。
 * 在这里 trim 会让「`"  "` 该报 `角色标识不能为空` 还是 `… 格式错误`」这类
 * 判定提前发生，而业务层对 `"  "` 的期望是前者（182 实测 `name: "  "` 回
 * `名称不能为空`，不是格式错误）。
 *
 * ## 三种「空」是三个不同结果
 *
 * 这是本文件最容易写错的地方，**每个类型各有一套**，182 逐条实测：
 *
 * | 提交（`Int` / `Long` / `Boolean`） | 结果 |
 * | --- | --- |
 * | 缺键 | `undefined`（调用方「不动这一列」/「没给」） |
 * | JSON `null` | `null`（显式清空） |
 * | `"null"`（小写，大小写敏感） | **`null`** |
 * | `""` / `"  "`（trim 后空） | **`null`** |
 * | `"NULL"` | 400 |
 *
 * 而 `String` 列**没有**「null 字面量」这一条：`"null"` 是字面量 `null` 四字符，
 * `""` 是空串（182 实测 `{"remark":"null"}` 落库 `"null"`）。`StringDeserializer`
 * 上没挂 `null` 识别，只有数值/布尔反序列化器有。
 *
 * 布尔还多一条 `Integer` 会收 Unicode 数字（`"١"` → 1，`Integer.parseInt` 的行为）；
 * TS 用 `Number()` 会得 `NaN` —— 记为有意偏离。
 */

import { platformError } from '@zjarlin/platform-http-contract/shared'
import { exactIntegerTextAt, parseJsonPreservingIntegers } from '@zjarlin/json-kit/shared'
import { javaLongOrNullOf } from '@zjarlin/scalar-kit/shared'
import { coerceDateTime, localDateOf } from './legacy-conditions.ts'

/**
 * Kotlin `PlatformWeb.kt` 的 `respondRequestBodyError()` 文案，逐字。
 *
 * 它同时覆盖**三种**失败：读不出 JSON、JSON 不是对象、Content-Type 不受支持。
 * Kotlin 侧它们是三个不同的异常（`ContentTransformationException` /
 * `BadRequestException` / `UnsupportedMediaTypeException`），但 `StatusPages`
 * 把它们都归到这一句 —— 所以这里也不区分。
 */
export const LEGACY_BODY_SHAPE_ERROR = '请求体缺失、格式错误或 Content-Type 不受支持'

const INT32_MIN = -2147483648
const INT32_MAX = 2147483647
const LONG_MIN = -9223372036854775808n
const LONG_MAX = 9223372036854775807n

/** Jackson 解析失败时抛的语义错误。**不是** `请求参数 … 格式错误`，见文件头。 */
function bodyShapeError(): Error {
  return platformError('validation', LEGACY_BODY_SHAPE_ERROR)
}

/**
 * 旧协议**写端点**的请求体判据：`call.receiveCrudEntity<T>()`。
 *
 * 这是第三条通道（另两条是 {@link receiveJsonBody} 的 `receive<T>()` 与
 * `receiveTextBody` 的 `receiveText()` + `readTree`），判据是
 * `receiveText()` + `objectMapper.readValue`：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `text/plain` + 合法 JSON 对象 | **200**（`receiveText()` 不看 `Content-Type`） |
 * | 不带 `Content-Type` | **200** |
 * | 空体 / 全空白 | 400 |
 * | 坏 JSON / 截断 / 尾随垃圾 | 400 |
 * | `[]` / `123` / `"str"` / `true` | 400 |
 * | 字面量 `null` | **500**（JVM 是 `getOrElse(...) must not be null`） |
 * | JSON 对象 + 未知键 | 200（未知键由实体层忽略） |
 *
 * 182 实测三组（`/system/tenant` `pb19`/`pb28`、`/system/dept` 文件头第九节、
 * `/system/post` 同通道），三组逐格一致 —— 所以判据放在共用层，不再各抄一份。
 *
 * ## 为什么字面量 `null` 在本函数里也归成 400
 *
 * JVM 的那条 500 是 `readValue<XxxDraft>("null")` 在 Kotlin 侧 `!!` 上炸的
 * 实现细节，不是契约：同一个前端提交 `null` 在 `list-by-condition`（读）上是
 * 「不带条件」。把它复刻成 500 会让「客户端发了坏形状」在监控里与真正的服务端
 * 异常混成一类。台账按「有意偏离」记账。
 *
 * ## 文案
 *
 * JVM 这里回的是 Jackson 的英文栈（`Unrecognized token …` /
 * `No content to map due to end-of-input…`），前端没有按它分类的分支。本仓既有
 * 纪律是归一成 {@link LEGACY_BODY_SHAPE_ERROR} 一句中文 —— 与
 * `receiveDeptWriteBody`（部门写侧）此前的口径完全相同。
 */
export function receiveCrudWriteBody(raw: string): Readonly<Record<string, unknown>> {
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    throw bodyShapeError()
  }
  let value: unknown
  try {
    value = parseJsonPreservingIntegers(trimmed)
  } catch {
    throw bodyShapeError()
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw bodyShapeError()
  }
  return value as Readonly<Record<string, unknown>>
}

/** 键是否**出现过**：`undefined` 与缺键都算「没给」，显式 `null` 算「给了空」。 */
function present(body: Readonly<Record<string, unknown>>, key: string): boolean {
  return key in body
}

/**
 * 可选文本（`String?` 属性）。
 *
 * 缺键 → `undefined`（调用方据此决定「不动这一列」）；`null` → `null`
 * （显式清空，182 实测 `{"remark": null}` 把库里清成 NULL）；数字/布尔 → 十进制文本。
 *
 * ⚠️ 字符串 `"null"` / `""` 在这里是**字面量**，不是 null：182 实测
 * `{"remark":"null"}` 落库 `"null"`、`{"remark":""}` 落库 `""`，而
 * `{"remark":null}` 落库 NULL。这条与 {@link legacyBodyInt} / {@link legacyBodyBool}
 * **相反**（那两个把 `"null"` / `""` 当成 null），因为 Jackson 的 `null` 字面量识别
 * 挂在数值/布尔反序列化器上，`StringDeserializer` 没有这个分支。三条各自照抄，
 * 不要统一。
 */
export function legacyBodyText(
  body: Readonly<Record<string, unknown>>,
  key: string,
  /**
   * 这个位置在**请求体原文**里的整数 token（{@link exactIntegerTextAt} 的结果）。
   *
   * 旁表方案只有「父容器 + 槽位」才查得到原文；把元素包成 `{ value }` 再调本函数的
   * 地方（数组元素、内联对象）必须把原文**顺带传进来**，否则那一路退回舍过的 `number`。
   */
  exactText?: string | undefined,
): string | null | undefined {
  if (!present(body, key)) {
    return undefined
  }
  const raw = body[key]
  if (raw === null) {
    return null
  }
  if (typeof raw === 'string') {
    return raw
  }
  // Jackson 的 `String` 反序列化收字符串、数字与**布尔**；容器（数组 / 对象）抛。
  // 布尔与数字都走 `String.valueOf`：`true` → `"true"`、`1.0` → `"1.0"`。
  //
  // 请求体解析层（`parseJsonPreservingIntegers`）把「经 `number` 中转会变」的
  // **整数** token 原文记在旁表里，这里按 (body, key) 取回来 ——
  // `{"productKey":2120767884497321984}` 因此落库就是那串 19 位（Jackson 的
  // `StringDeserializer` 收数字时用的正是原始 token 文本）。
  //
  // 调用方传了 `exactText` 就用它（数组元素 / 内联对象那条路自己查表）。
  // **剩下**的已知偏离只在「非整数写法」上：`1e21` → `"1e+21"`、`1.0` → `"1"`、
  // `1.50` → `"1.5"`。那三个 token 经 `number` 中转后原文已经丢了，补不回来；
  // 台账记着偏离，不为它们去改写解析器的数值路径（`1.0` 与 `1` 在 JS 里是同一个值，
  // 要保区分只能把整个解析层换成 token 流）。
  const exact = exactText ?? exactIntegerTextAt(body, key)
  if (exact !== undefined) {
    return exact
  }
  if (typeof raw === 'number' || typeof raw === 'boolean') {
    return String(raw)
  }
  throw bodyShapeError()
}

/** `Int?`：截断浮点、收数字字符串、越 int32 报错。 */
export function legacyBodyInt(
  body: Readonly<Record<string, unknown>>,
  key: string,
  /** 同 {@link legacyBodyText} 的 `exactText`（数组元素 / 内联对象那条路要传）。 */
  exactText?: string | undefined,
): number | null | undefined {
  const text = integerTextOf(body, key, true, exactText)
  if (text === undefined || text === null) {
    return text
  }
  const parsed = Number(text)
  if (parsed < INT32_MIN || parsed > INT32_MAX) {
    throw bodyShapeError()
  }
  return parsed
}

/**
 * `Long?`：同上，64 位。
 *
 * 返回**十进制字符串**而不是 `number`：主键会到 `2123793777171582976`
 * （超过 `Number.MAX_SAFE_INTEGER`），经 `number` 中转就再也指不回同一行。
 */
export function legacyBodyLong(
  body: Readonly<Record<string, unknown>>,
  key: string,
  /** 同 {@link legacyBodyText} 的 `exactText`（数组元素 / 内联对象那条路要传）。 */
  exactText?: string | undefined,
): string | null | undefined {
  const text = integerTextOf(body, key, true, exactText)
  if (text === undefined || text === null) {
    return text
  }
  const parsed = BigInt(text)
  if (parsed < LONG_MIN || parsed > LONG_MAX) {
    throw bodyShapeError()
  }
  return parsed.toString()
}

/**
 * `Long`（**非**可空）的严格变体：`"null"` / `""` / 空白一律 400。
 *
 * 只给 `SystemMenu.parentId` 这种「平铺外键列」用。它不是 `Long?` 而是
 * **另一个字段**：实体的 `parent: SystemMenu?` 是 `@ManyToOne`，`parentId` 是
 * Jimmer 生成的**平铺 id 属性**（`@IdView`）。两个字段走的是**不同的反序列化器**：
 *
 * | 提交（同一个值） | `parent: {"id": X}` | `parentId: X` |
 * | --- | --- | --- |
 * | `null` | 清空 → NULL | 清空 → NULL |
 * | `"null"` | — （对象位置给字符串是 400） | **400** |
 * | `""` / `"  "` | — | **400** |
 * | `" 100 "` / `"+100"` | 100 | 100 |
 * | `0` / `-1` / 悬挂 id | NULL（目标查不到） | NULL（目标查不到） |
 *
 * 「`"null"` 是 400」这条与 `Long?` 相反，182 实测（v52）：
 * `menus:[{id:1002,parentId:"null"}]` 回 `请求体缺失、格式错误或 Content-Type 不受支持`，
 * 而同一个字符串给 `sort` 是把列清成 NULL。原因在 Jackson 侧：`parentId` 的
 * 反序列化器没有 `ALLOW_COERCION_OF_SCALARS` 的 null 字面量分支 ——
 * 它是 Jimmer 生成的 `@IdView` 属性，走的是纯 `Long` 通道。
 */
export function legacyBodyLongStrict(
  body: Readonly<Record<string, unknown>>,
  key: string,
  /** 同 {@link legacyBodyText} 的 `exactText`（数组元素 / 内联对象那条路要传）。 */
  exactText?: string | undefined,
): string | null | undefined {
  const text = integerTextOf(body, key, false, exactText)
  if (text === undefined || text === null) {
    return text
  }
  const parsed = BigInt(text)
  if (parsed < LONG_MIN || parsed > LONG_MAX) {
    throw bodyShapeError()
  }
  return parsed.toString()
}

/**
 * 整数的**文本形态**：这一层只做「Jackson 会认什么」的判定，范围检查交给调用方
 * （`Int` 与 `Long` 的边界不同，但转换规则相同）。
 *
 * 浮点按 `Math.trunc` 截断（`1.9 → "1"`、`-0.5 → "0"`）；`NaN` / `Infinity` 是
 * 400（Jackson 也写不出去）。字符串走 `trim` 后交给 `javaLongOrNullOf` —— 请求体
 * 这条通道在 JVM 上除了 `Long.parseLong` 本身，还会经过 Jackson 的字符串 trim，
 * 所以 `" 5 "`、`" ٣١ "` 都是合法值。
 *
 * `nullLiteral` 决定 `""` / 全空白 / `"null"` 是读成 null 还是 400：
 * - `Long?` / `Int?`（`nullLiteral: true`）→ `null`：182 实测 `{"sort":"null"}` 把
 *   42 改成 NULL；`status`（NOT NULL）由调用方跳过这一列；`update.id` /
 *   `menus[].id` 下游按「没给」报 400 / 500。
 * - `parentId` 平铺列（`nullLiteral: false`）→ 400，见 {@link legacyBodyLongStrict}。
 *
 * Unicode 数字（`"١"`，阿拉伯-印度数字 1）在 JVM 上是合法值：Jackson 的
 * `IntegerDeserializer` / `LongDeserializer` 对字符串走 `Integer.parseInt` /
 * `Long.parseLong`，二者逐字符调用 `Character.digit(ch, 10)`，认 Unicode 的 Nd 类。
 * 这里不能继续用 `/^[+-]?\d+$/`：同一个 `"٣١"` 在 JVM 上落库 31、在 TS 上 400，
 * 是「同一请求两端同结果」的直接分叉。字符表与 int64 边界只在
 * `@zjarlin/scalar-kit` 维护一份（`javaLongOrNullOf`），本函数负责 Jackson 的
 * trim 与 `"null"` 字面量两档外层语义。
 */
function integerTextOf(
  body: Readonly<Record<string, unknown>>,
  key: string,
  nullLiteral: boolean,
  exactText: string | undefined,
): string | null | undefined {
  if (!present(body, key)) {
    return undefined
  }
  const raw = body[key]
  if (raw === null) {
    return null
  }
  // 旁表里的原文（见 `parseJsonPreservingIntegers`）：19 位整数经 `number` 中转
  // 会变成另一个 id，只有原文才指得回同一行。
  const exact = exactText ?? exactIntegerTextAt(body, key)
  if (exact !== undefined) {
    return exact
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      throw bodyShapeError()
    }
    return String(Math.trunc(raw))
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed.length === 0 || trimmed === 'null') {
      if (nullLiteral) {
        return null
      }
      throw bodyShapeError()
    }
    // Jackson 在字符串分支先读成 `String` 再交给 parse 系列，而 Kotlin 侧的
    // `trim()` 已把两端空白去掉；`javaLongOrNullOf` 本身不 trim（与查询串的
    // `Long.parseLong` 同口径）。两者拼起来，`" ٣١ "` 在请求体里是 31。
    const parsed = javaLongOrNullOf(trimmed)
    if (parsed === null) {
      throw bodyShapeError()
    }
    return parsed
  }
  throw bodyShapeError()
}

/**
 * 布尔属性（`Boolean?`）。
 *
 * Jackson 收：
 * - `true` / `false`；
 * - `"true"` / `"false"`（大小写不敏感、允许前后空白，182 实测 `"TRUE"` 通过）；
 * - **任意整数值数字**（`1` / `2` / `-1` → `true`，`0` → `false`）；
 * - `""` / 全空白 / `"null"` → **`null`**（与 {@link legacyBodyInt} 同一条）；
 * - `"NULL"` / `"1"` / `1.5` → 400。
 *
 * 「收整数」这条容易被写成「拒绝」或 `Boolean(raw)`：
 * - `Boolean(1.5)` 是 `true`，而 JVM 上是 400；
 * - `raw === 1` 会漏掉 `2` / `-1`（实测都是 `true`）。
 * 这是 Jackson `BooleanDeserializer` 对数字的处理，不是「宽松」—— 照抄。
 */
export function legacyBodyBool(
  body: Readonly<Record<string, unknown>>,
  key: string,
): boolean | null | undefined {
  if (!present(body, key)) {
    return undefined
  }
  const raw = body[key]
  if (raw === null) {
    return null
  }
  if (typeof raw === 'boolean') {
    return raw
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
      throw bodyShapeError()
    }
    return raw !== 0
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed.length === 0 || trimmed === 'null') {
      return null
    }
    if (/^true$/i.test(trimmed)) return true
    if (/^false$/i.test(trimmed)) return false
  }
  throw bodyShapeError()
}

/**
 * 唯一的关联引用（`{"creator": {"id": 1}}`）。
 *
 * Kotlin 侧这两个属性是 `@ManyToOne SystemUser`，Jackson 把它读成
 * `SystemUser` 的 Draft —— 所以**只接受对象**：
 *
 * - `{"id": 1}` → `"1"`；
 * - `null` → `null`（清空，182 实测 `{"creator":null}` 把列清成 NULL）；
 * - 缺键 → `undefined`（不动）；
 * - `{"id": 0}` / `{"id": 99999}` → **照样落库**（0 / 99999）：`ForeignKeyType.FAKE`
 *   不校验目标存在性（182 实测）；
 * - `{"id": ""}` / `{"id": "  "}` / `{"id": "null"}` → 同 `{"id": null}`，**500**；
 * - `1`（裸数字）→ **400**（Jackson 无法把数字读成对象）；
 * - `{"id": null}` → **500**（Jimmer 拿不到目标实体）。
 *
 * 最后一条特意不复刻成 400：它不是参数错误，是服务端无法构造草稿。归成 400 会让
 * 「客户端传了坏形状」与「服务端缺能力」在监控里混成一类。
 */
export function legacyBodyRef(
  body: Readonly<Record<string, unknown>>,
  key: string,
): string | null | undefined {
  if (!present(body, key)) {
    return undefined
  }
  const raw = body[key]
  if (raw === null) {
    return null
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw bodyShapeError()
  }
  const record = raw as Readonly<Record<string, unknown>>
  const id = record.id
  // 内层 `id` **不是** `Long?` 的宽松语义：`""` / `"null"` 在这里是 500 而不是
  // 「清空」。原因在 Jimmer —— 它要拿这个 id 去构造目标实体的 Draft，
  // 拿不到就抛 `IllegalArgumentException`（182 实测 v40：
  // `parent: {"id": ""}` 与 `{"id": null}` 都是 500，不是 400、也不是写 NULL）。
  // 所以这一段自己判，不借 {@link legacyBodyLong}（那个会把 `""` 读成 null）。
  if (id === undefined || id === null) {
    throw new Error(`请求体 ${key} 缺少 id，无法构造关联实体`)
  }
  if (typeof id === 'string' && (id.trim().length === 0 || id.trim() === 'null')) {
    throw new Error(`请求体 ${key} 的 id 读不出主键，无法构造关联实体`)
  }
  // 内层 `id` 的原文按 **(那个对象, "id")** 从旁表取：`{"parent":{"id":2120767884497321984}}`
  // 里 19 位 id 经 `number` 中转会指向另一行。
  return legacyBodyLong(record, 'id') ?? null
}

/**
 * `LocalDateTime?` 属性（`expireTime` / `loginDate` / `createTime` / `updateTime`）。
 *
 * Jackson 的 `LocalDateTimeDeserializer` 分两支，两支的判据**不同**（182 实测，
 * `/system/tenant/create` 与 `/system/tenant/update` 逐条对拍）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `"2099-01-01 00:00:00"` / 前后带空白 | 原值 |
 * | `"2099-01-01T00:00:00"` / `t` 分隔 | `2099-01-01 00:00:00` |
 * | `"2099-01-01T00:00"`（ISO 省秒） | `2099-01-01 00:00:00` |
 * | `"2099-01-01 00:00"`（**空格**省秒） | **400** |
 * | `"2099-01-01 00:00:00.5"`（空格 + 小数） | **400** |
 * | `"2099-01-01T00:00:00."`（尾点） | 收（整秒） |
 * | `"2099-01-01T00:00:00.123456789"` | 落库 `…00.123457`（PG 微秒 + 四舍五入） |
 * | `"2099-02-31 10:00:00"`（空格，越界日） | `2099-02-28 10:00:00`（**钳位**） |
 * | `"2099-02-29T10:00:00"`（ISO，越界日） | **400**（ISO 支是 strict） |
 * | `""` / `"abc"` / `"2099-01-01"`（纯日期） / 数字 / 数组 / 布尔 | 400 |
 * | 显式 `null` | `null`（写 SQL NULL） |
 *
 * 判据本体已经在 {@link coerceDateTime} 里（查询串与请求体走同一套 SMART/ISO 规则，
 * 那边的注释逐条记着实测）。这里只多做一件事：**小数秒四舍五入到 6 位**。
 *
 * 为什么不能直接用 `coerceDateTime` 的输出：它的 `microsecondsOf()` 是**截断**
 * （那是查询串对拍的需要 —— PostgreSQL 把第 7 位之后截掉，`.000000001` 命中
 * 整秒那一行）。写库不同：PG 的 `timestamp` 是微秒精度且**四舍五入**，
 * 实测写入 `.123456789` 落库是 `.123457`。截断会得到 `.123456`，
 * 两种方言从此给出不同的字节。
 */
export function legacyBodyDateTime(
  body: Readonly<Record<string, unknown>>,
  key: string,
): string | null | undefined {
  if (!present(body, key)) {
    return undefined
  }
  const raw = body[key]
  if (raw === null) {
    return null
  }
  const parsed = coerceDateTime(raw)
  if (parsed === null) {
    throw bodyShapeError()
  }
  return roundToMicroseconds(parsed)
}

/**
 * `LocalDate?` 属性（`entryDate`）。
 *
 * 与 {@link legacyBodyDateTime} **不是**同一条通道：平台上只给 `LocalDateTime` 注册了
 * 自定义反序列化器（`PlatformJackson.kt` 的 `PlatformLocalDateTimeDeserializer`），
 * `LocalDate` 走的是 Jackson 的**默认** `LocalDateDeserializer`。所以它接受三类输入，
 * 且三者的判据各不相同 —— 182 逐条实测（JVM `:48095` / 库 `wt_user_probe`，
 * `POST /system/user/create` 后回读 `entryDate`）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `"2020-03-04"` | ✓（两侧 `trim`：`" 2020-03-04 "` 同样收） |
 * | `"2020-03-04T00:00:00"` / `T10:00` / `T10:00:00.5` / `T10:00:00.123456789` / 尾 `Z` | ✓（ISO 分支） |
 * | `"2020-03-04 00:00:00"`（空格分隔） | **400** |
 * | `"2020-03-04T10:00:00+08:00"` / `-05:00` | **400**（`ISO_LOCAL_TIME` 不含偏移） |
 * | 小写 `t` / 小写 `z` / `T24:00:00` / `T10:60:00` / `T10` | **400**（ISO 分支是 strict） |
 * | `"2020-02-31T00:00:00"` / `"2019-02-29T00:00:00"` | **400**（不钳位） |
 * | `"2020-03-04T10:00:00."`（尾点） | ✓（`appendFraction(0, 9, true)`） |
 * | `"2020-03-04T10:00:00.1234567890"`（10 位小数） | **400** |
 * | `"2020-1-2"` / `"2020-3-04"` / `"20200304"` / `"2020-03-04Z"`（无 `T`） | **400** |
 * | `"+0001-01-01"` / `"+1000-01-01"` | **400**（`SignStyle.EXCEEDS_PAD`：`+` 只在位数 > 4 时合法） |
 * | `"+10000-01-01"` / `"+00001-01-01"` | ✓（5 位以上） |
 * | `"-0001-01-01"` / `"-0999-01-01"` / `"-2020-03-04"` | ✓（负号恒合法；`"-0000-01-01"` 是 **400**） |
 * | `"999-01-01"`（3 位年） | **400**（`minWidth = 4`） |
 * | `"999999999-01-01"` / `"10000-01-01"`（> 4 位但不带符号） | **400**（`EXCEEDS_PAD` 的另一半：位数超 4 时符号必填） |
 * | `[2020,3,4]` | ✓ |
 * | `[2020,3]` / `[2020]` / `[2020,3,4,5]` / `["2020",3,4]` / `[null,3,4]` / `[2020,13,4]` / `[2020,2,31]` | **400** |
 * | `[2020.0,3,4]` / `[2020,3,4.0]`（浮点字面量） | JVM **400**；TS 收（已知偏离，见下） |
 * | `""` / `"  "` / `null` | → `null`（写 NULL） |
 * | 数字 = **epochDay**：`0`→`1970-01-01`、`1`→`1970-01-02`、`-1`→`1969-12-31`、`12345`→`2003-10-20`、`20000`→`2024-10-04` | ✓ |
 * | `1.5` / `12345.9` | **400** |
 *
 * ## 两个最容易写反的地方
 *
 * **一、数字是 epochDay，不是 epoch 毫秒。** 这条被前一版实现写成了毫秒
 * （`12345` → `1970-01-01`），而 182 上是 `2003-10-20` —— 也就是
 * `LocalDate.ofEpochDay(12345)`。区别在 `LocalDateDeserializer` 的数字分支：
 * 它走 `LocalDate.ofEpochDay(long)`，与 `java.util.Date` 的「毫秒时间戳」无关。
 * 判据边界也跟着变：`365243219162`（`LocalDate.MAX`）以内合法，之外的数是 400。
 *
 * **二、ISO 分支靠 `charAt(10) === 'T'` 分流，且 `Z` 是先去掉再解析。**
 * 源码（jackson `LocalDateDeserializer._fromString`）是
 *
 * ```
 * if (string.length() > 10 && string.charAt(10) == 'T') {
 *     if (string.endsWith("Z")) return LocalDateTime.parse(string.substring(0, len-1), ISO_LOCAL_DATE_TIME).toLocalDate();
 *     return LocalDateTime.parse(string, ISO_LOCAL_DATE_TIME).toLocalDate();
 * }
 * return LocalDate.parse(string);
 * ```
 *
 * 所以 `"2020-03-04Z"`（第 10 位不是 `T`）走的是 `LocalDate.parse` → 400，
 * 而 `"2020-03-04T10:00:00Z"` 去掉 `Z` 之后是合法 ISO。**不能**把它们统一成
 * 「先剥掉 `Z` 再判断」，那会把前者从 400 变成 200。
 *
 * ## 数组里的浮点字面量：JVM 400、TS 照收（已知偏离）
 *
 * Jackson 的数组分支读的是 `JsonToken.VALUE_NUMBER_INT`，`2020.0` 是
 * `VALUE_NUMBER_FLOAT` 于是直接 400（实测 `[2020.0,3,4]` / `[2020,3,4.0]` 都是 400）。
 * TS 侧的 `JSON.parse` 把 `2020.0` 变成 `2020`，两者在这个对象上**已经无法区分**
 * —— 要还原只能重新扫原始请求体文本。与 `legacyBodyText` 的「数字 token 原文」是
 * 同一族的偏离，台账统一记了一条：真实前端提交数组形态的日期时只会给整数。
 *
 * ## 负年份能存进去，但 TS 侧存不进去（已知偏离）
 *
 * JVM 上 `"-2020-03-04"` 落库是 `2021-03-04 BC`（PostgreSQL 的 BC 表示），
 * 响应回 `-2020-02-16`（BC → 公历的换算发生在 JDBC 层，见 `legacy-rows.ts` 的
 * {@link legacyDateText}）。TS 侧这条路径把日期当**文本**交给 PostgreSQL，
 * 而 `'-2020-03-04'::date` 是 `invalid input syntax`，于是回 500 而不是 200。
 * 公元前日期在业务上不可能出现（`entry_date` 是入职日期），台账已按「有意偏离」记账。
 */
export function legacyBodyLocalDate(
  body: Readonly<Record<string, unknown>>,
  key: string,
): string | null | undefined {
  if (!present(body, key)) {
    return undefined
  }
  // 判据只有一份，住在 `legacy-conditions.ts` 的 `localDateOf()`：请求体通道与
  // 判据通道（`POST list-by-condition`）必须给同一个 `entryDate` 同一个结论，
  // 否则「表单能填、筛选不认」这类分叉会长期藏着。差别只在这里把两种失败
  // 翻成**这条通道**的文案（请求体形状错误 vs 请求参数格式错误）。
  const coerced = localDateOf(body[key])
  if (coerced.kind === 'absent') {
    return null
  }
  if (coerced.kind === 'invalid' || coerced.text === undefined) {
    throw bodyShapeError()
  }
  return coerced.text
}

/**
 * `@Serialized List<String>?` 属性（`websites`）。
 *
 * Jackson 只接受真数组：字符串（`"a.test"`）、数字（`5`）、对象、数组里套数组
 * 全是 400。元素按 `String` 反序列化，所以布尔与数字都收 —— **数字保留 token 原文**
 * （`1.0` → `"1.0"`、`1e30` → `"1e+30"`），`null` 元素原样留在数组里。
 *
 * TS 侧的已知偏离：`JSON.parse` 已经把 token 变成 `number`，原文丢了。
 * `String(1.0)` 是 `"1"` 而 JVM 是 `"1.0"`。这是 `legacyBodyText` 里那条
 * 「数字 token 原文」偏离的同一族，台账已记账，不为它去改写 JSON 解析器。
 */
export function legacyBodyTextArray(
  body: Readonly<Record<string, unknown>>,
  key: string,
): readonly (string | null)[] | null | undefined {
  if (!present(body, key)) {
    return undefined
  }
  const raw = body[key]
  if (raw === null) {
    return null
  }
  if (!Array.isArray(raw)) {
    throw bodyShapeError()
  }
  return raw.map((element, index) => {
    if (element === null) {
      return null
    }
    if (typeof element === 'string') {
      return element
    }
    // 布尔与数字走 `String.valueOf`；容器抛（Jackson 无法把对象读成 String）。
    // 旁表里按 **(数组, 下标)** 取**原始 token 文本**，与 Jackson 的
    // `StringDeserializer` 同口径。
    const exact = exactIntegerTextAt(raw, index)
    if (exact !== undefined) {
      return exact
    }
    if (typeof element === 'number' || typeof element === 'boolean') {
      return String(element)
    }
    throw bodyShapeError()
  })
}

/**
 * `@Serialized List<Long>?` 属性（`menuIds` / `roleIds` / `deptIds` / `postIds`）。
 *
 * 元素走 `Long?` 的宽松语义：`1.0` → `"1"`（截断）、`"3"` → `"3"`、
 * `null` → 留在数组里（不是 400）、`""` / `"null"` → 也是 `null`
 * （182 实测 `menuIds:[""]` 与 `["null"]` 都落库成 `[null]`）。
 * 数组位置给字符串（`"1,2"`）、对象、布尔都是 400。
 *
 * 返回 `null` 元素的数组，调用方决定怎么落库：`@Serialized List` 允许 `null` 元素
 * （实测 `menu_ids` 是 `[1, 2, 3, null]`），这与「显式 `null` 表示清空整个属性」是
 * 两件事，所以这里不折叠。
 */
export function legacyBodyLongArray(
  body: Readonly<Record<string, unknown>>,
  key: string,
): readonly (string | null)[] | null | undefined {
  if (!present(body, key)) {
    return undefined
  }
  const raw = body[key]
  if (raw === null) {
    return null
  }
  if (!Array.isArray(raw)) {
    throw bodyShapeError()
  }
  return raw.map((element, index) => {
    // 复用 `Long?` 那一整套（截断 / trim / 范围 / null 字面量）：包成 `{value}` 再取，
    // 原文按 **(数组, 下标)** 从旁表取（19 位 id 经 `number` 中转会指向另一行）。
    const parsed = legacyBodyLong({ value: element }, 'value', exactIntegerTextAt(raw, index))
    return parsed ?? null
  })
}

/**
 * 小数秒**四舍五入**到微秒（6 位），并去掉尾零。
 *
 * 与 `coerceDateTime` 的 `microsecondsOf()` 不同（那个是**截断**，见其注释）：
 * 写库要的是 PostgreSQL `timestamp` 的真实落库值，而它的第 7 位会**进位**。
 * 182 实测（探针 `p69`）：提交 `2099-01-01T00:00:00.123456789`，
 * 库里是 `2099-01-01 00:00:00.123457`。截断会得到 `.123456`。
 *
 * 进位溢出到整秒的情况（`.9999999`）也要跟着把秒上加一 —— 否则会写出
 * `…:59.1000000` 这种不存在的时刻，PostgreSQL 会直接报错。
 */
function roundToMicroseconds(text: string): string {
  const dot = text.indexOf('.')
  if (dot < 0) {
    return text
  }
  const fraction = text.slice(dot + 1)
  if (fraction.length <= 6) {
    return fraction.length === 0 ? text.slice(0, dot) : text
  }
  const keep = fraction.slice(0, 6)
  const roundUp = Number(fraction[6]) >= 5
  let micros = Number(keep) + (roundUp ? 1 : 0)
  const base = text.slice(0, dot)
  if (micros < 1_000_000) {
    const padded = String(micros).padStart(6, '0').replace(/0+$/, '')
    return padded.length === 0 ? base : `${base}.${padded}`
  }
  // 进位到整秒：把 `yyyy-MM-dd HH:mm:ss` 的秒 +1。日历进位交给 `Date`
  // （`Date.parse` 认可 `YYYY-MM-DDTHH:mm:ss` 这种定宽文本，且不做时区换算）。
  const advanced = new Date(`${base.replace(' ', 'T')}Z`)
  if (Number.isNaN(advanced.getTime())) {
    throw bodyShapeError()
  }
  advanced.setUTCSeconds(advanced.getUTCSeconds() + 1)
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0')
  return `${pad(advanced.getUTCFullYear(), 4)}-${pad(advanced.getUTCMonth() + 1)}`
    + `-${pad(advanced.getUTCDate())} ${pad(advanced.getUTCHours())}`
    + `:${pad(advanced.getUTCMinutes())}:${pad(advanced.getUTCSeconds())}`
}
