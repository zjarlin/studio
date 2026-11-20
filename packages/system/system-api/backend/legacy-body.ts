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

import { platformError } from '@zjarlin/platform-http/shared'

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
  // 已知偏离：JVM 用的是 JSON 里的**原始 token 文本**（`1e21` → `"1e21"`、
  // `1.0` → `"1.0"`、`123456789012345678901` 原样 21 位）。TS 侧 `JSON.parse`
  // 已经把 token 变成 `number`，原文丢了 —— 只能给 `String(raw)` 的规范化结果。
  // 记账在 `migration-ledger.md`，不为它去改写 JSON 解析器。
  if (typeof raw === 'number' || typeof raw === 'boolean') {
    return String(raw)
  }
  throw bodyShapeError()
}

/** `Int?`：截断浮点、收数字字符串、越 int32 报错。 */
export function legacyBodyInt(
  body: Readonly<Record<string, unknown>>,
  key: string,
): number | null | undefined {
  const text = integerTextOf(body, key, true)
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
): string | null | undefined {
  const text = integerTextOf(body, key, true)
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
): string | null | undefined {
  const text = integerTextOf(body, key, false)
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
 * 400（Jackson 也写不出去）。字符串走 `trim` + 整数正则 —— `Integer.parseInt`
 * 自己就 trim，`" 5 "` 在 JVM 上是合法的 5（182 实测 `sort: "5"` 通过）。
 *
 * `nullLiteral` 决定 `""` / 全空白 / `"null"` 是读成 null 还是 400：
 * - `Long?` / `Int?`（`nullLiteral: true`）→ `null`：182 实测 `{"sort":"null"}` 把
 *   42 改成 NULL；`status`（NOT NULL）由调用方跳过这一列；`update.id` /
 *   `menus[].id` 下游按「没给」报 400 / 500。
 * - `parentId` 平铺列（`nullLiteral: false`）→ 400，见 {@link legacyBodyLongStrict}。
 *
 * Unicode 数字（`"١"`，阿拉伯-印度数字 1）在 JVM 上是合法值（`Integer.parseInt`
 * 认它，实测落库 1），TS 的 `/^[+-]?\d+$/` 不认 —— 这是**已知且有意**的偏离：
 * 复刻 `Character.digit` 的 30 多个 Unicode 数字区间会让这里变成一张字符表，
 * 而真实请求里不可能出现。
 */
function integerTextOf(
  body: Readonly<Record<string, unknown>>,
  key: string,
  nullLiteral: boolean,
): string | null | undefined {
  if (!present(body, key)) {
    return undefined
  }
  const raw = body[key]
  if (raw === null) {
    return null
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
    if (!/^[+-]?\d+$/.test(trimmed)) {
      throw bodyShapeError()
    }
    return BigInt(trimmed).toString()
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
  return legacyBodyLong({ id }, 'id') ?? null
}
