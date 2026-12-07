/**
 * **JSON 数字 token 的原文保真**：解析一段 JSON 原文，但让每个数字在之后的
 * 序列化里还原成原文的字节。
 *
 * ## 为什么它是**线协议**能力，不是某个功能包的
 *
 * 响应从处理器回到客户端要经过**两次** JSON 往返：
 *
 * | 段 | 谁做 | 丢什么 |
 * | --- | --- | --- |
 * | 处理器 → Elysia | `JSON.stringify` 写正文 | 若值只是 JS `number`，19 位整数早被舍 |
 * | Elysia → 适配器 | `RouteApp.handle` 的 `parseJson(text)` 再解析一遍 | `rawJSON` 标记若有，就在这里丢 |
 * | 适配器 → 客户端 | `jsonResponse()` 再 `JSON.stringify` 一次 | —— |
 *
 * 中间那次「解析回来」是最容易漏的一环：单看处理器或单看信封层都测不出问题，
 * 症状是**便宜的**那条路径（Elysia 直出）对、真实路径（经适配器）错，
 * 而两者的用例各自都能绿。
 *
 * 所以判据放在这里，三处共用同一份：{@link parseJsonPreservingNumbers} 给
 * 「库里读到的 JSON 原文」（`iot-device` 的遥测/操作记录）、
 * {@link parseJsonTextPreservingNumbers} 给「线上一段 JSON 正文」（路由适配器）。
 * 各写一份的后果不是多几行，是**同一条数据在两条路径上给出两个值**。
 *
 * ## 谁需要它
 *
 * 只有读侧把 JSON 列投影成**文本**、或者在这里拿到的是线上**原文**时才成立。
 * `pg` 若已把 `jsonb` 解析成 JS 对象，原文已经没了，补不回来 —— 那时本条退回
 * 朴素解析（不静默给出错值：19 位整数会被舍，但至少不是「看起来对的另一个数」）。
 */
export function parseJsonPreservingNumbers(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (text.length === 0) return null
  const raw = rawJsonFactory()
  if (raw === null) return JSON.parse(text)
  return JSON.parse(text, preservingReviver(raw) as never)
}

/**
 * 与 {@link parseJsonPreservingNumbers} 同判据，但**宽容**：坏 JSON 回原串。
 *
 * 这是路由适配器要的那一条（`RouteApp.handle` 把处理器正文读回来那一处）：
 * 处理器可能返回纯文本（`return 'ok'`），Elysia 原样写出，适配器读回来时它不是 JSON。
 * 那条路径必须保持那个字符串 —— 不能因为「想保真数字」把非 JSON 响应变成 `null`。
 *
 * 空串另外给 `null`：适配器原本就是 `text.length === 0 ? null : parseJson(text)`。
 */
export function parseJsonTextPreservingNumbers(text: string): unknown {
  if (text.length === 0) return null
  try {
    return parseJsonPreservingNumbers(text)
  } catch {
    return text
  }
}

/**
 * 取一个「保真数字」的**数值**（`JSON.rawJSON` 标记 → `number`）。
 *
 * 判据函数（信封、错误标记、状态码）读的是**语义**，不是原文。而经过
 * {@link parseJsonTextPreservingNumbers} 之后，`404`、`businessCode: 100200300` 这类
 * 数字可能被包成 `{ rawJSON: "404" }` —— 直接用 `typeof value === 'number'` 判断会
 * 判成「不是数字」，症状是**错误信封不再被认出来**（HTTP 200 里塞着错误体，
 * 或者 `NOT_HANDLED` 变成一次正常返回）。所以判据一侧统一走这里。
 *
 * 普通 `number` 原样返回；标记对象解出 `rawJSON` 再 `Number(...)`；其余给 `undefined`。
 * 注意它只用于**判据**，对外输出仍然靠标记本身保原文 —— 不要把解出来的值写回响应。
 */
export function jsonNumberValue(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'object' && value !== null && 'rawJSON' in value) {
    const raw = (value as { rawJSON?: unknown }).rawJSON
    if (typeof raw !== 'string') return undefined
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

/**
 * 「保真数字」标记（{@link parseJsonPreservingNumbers} 的产物）→ **原文 token**。
 *
 * 与 {@link jsonNumberValue} 的分工：那个回答「这个值在数值上是什么」（判据用），
 * 这个回答「这个值在原文里写的是什么」（转文本用）。两件事在 DTO 里是分开的：
 * `Integer` / `Double` 字段要数值，`String` 字段拿到同一个数字 token 时 Jackson
 * 给的是**token 原文**（`{"port": 2121000000000000009}` 读进 `port: String` 是
 * `"2121000000000000009"`）。
 *
 * 只认**标记本身**（`JSON.rawJSON` 产物的原型是 `null`、只有一个 `rawJSON` 串），
 * 不认普通对象 —— 一个真的存成 `{"rawJSON":"9"}` 的 jsonb 文档不能被当成标记，
 * 否则读侧会把用户数据当成框架元信息。
 */
export function jsonTokenText(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  if (Object.getPrototypeOf(value) !== null) return undefined
  if (!Object.prototype.hasOwnProperty.call(value, 'rawJSON')) return undefined
  const raw = (value as { rawJSON?: unknown }).rawJSON
  return typeof raw === 'string' ? raw : undefined
}

/**
 * 整数原文保真（旁表）的实现已下沉到 `@zjarlin/json-kit/shared`。
 *
 * 为什么下沉：同一份能力现在被 HTTP 请求体接收层、MQTT 报文解码与原始帧推送
 * 共用；放在本包会让协议包反向依赖带 `elysia` 的 HTTP 层。这里保留同名导出，
 * 既有调用方的 import 路径不变，判据与实现仍然只有一份。
 *
 * `parseJsonPreservingNumbers()`（响应侧 `JSON.rawJSON` 标记）与 Jackson 数字
 * 写法住在 `numbers.ts`：它们服务于线协议与 JVM 对拍，不属于通用 JSON 语义。
 */
export {
  copyIntegerText,
  exactIntegerTextAt,
  integerTextFidelityAvailable,
  jsonSourceFidelityAvailable,
  parseJsonPreservingIntegers,
  parseJsonWithNumberSources,
  stringifyJsonPreservingIntegers,
  type NumberSources,
} from "@zjarlin/json-kit/shared"

/** reviver 里拿到的第三个参数（ES2025）。标准库里还没有这个类型。 */
interface JsonSourceContext {
  /** 当前值的 **JSON 原文 token**（仅对原始类型给出）。 */
  readonly source?: string
}

type RawJsonFactory = (text: string) => unknown

function rawJsonFactory(): RawJsonFactory | null {
  const factory = (JSON as unknown as { rawJSON?: unknown }).rawJSON
  return typeof factory === 'function' ? (factory as RawJsonFactory) : null
}

/**
 * **Jackson 的数字写法**：把 JSON 原文里的一个数字 token 变得与 JVM 侧逐字节相同。
 *
 * ## 为什么不能「原文照搬」（实测推翻了这个更简单的假设）
 *
 * 第一版这里是「每个数字都包成原文」，在 `wt_tele_probe` 上与 JVM 对拍后发现浮点全错。
 * JVM 的规则是**按类型分叉**的（`ObjectMapper` 读 `jsonb` 的结果）：
 *
 * | 原文 token | 读成 | 写出 | 本仓「原文照搬」 |
 * | --- | --- | --- | --- |
 * | `9223372036854775807` | `Long` | `9223372036854775807` | 同 ✓ |
 * | `1000000000000000000000`（22 位） | `BigInteger` | 原样 | 同 ✓ |
 * | `1.50` | `Double` | `1.5` | `1.50` ✗ |
 * | `20.0` | `Double` | `20.0` | `20.0` ✓（碰巧） |
 * | `2.5000` | `Double` | `2.5` | `2.5000` ✗ |
 * | `1e-7`（jsonb 存 `0.0000001`） | `Double` | `1.0E-7` | `0.0000001` ✗ |
 * | `1.2345678901234567890123` | `Double` | `1.2345678901234567` | 原文 ✗ |
 *
 * 也就是说：**整数**是精确的（`Long` / `BigInteger`），**小数**一律过 `double` 再按
 * `Double.toString()` 写。后者与 `JSON.stringify(number)` 多数时候相同，但在两处不同 ——
 * 整数值的浮点要带 `.0`（`100.0` 不是 `100`），科学计数法要大写 `E` 且尾数必有小数位
 * （`1.0E-7` 不是 `1e-7`）。
 *
 * ## 判据：只在「两种写法不同」时才打标记
 *
 * 标记是**不透明对象**（`typeof` 不是 `number`、`!== 0`、`toEqual(0)` 不成立），
 * 所以能保持普通 `number` 就保持 —— 否则所有数值判据都会静默失效（实测：字节通道的
 * `{head:[0,255,16]}` 三条用例直接红，`code === 0` 这类判断也全部变假）。
 *
 * 于是本函数只在 `JSON.stringify(JS 值) !== JVM 写法` 时返回标记，其余返回普通数字。
 */
function preservingReviver(raw: RawJsonFactory) {
  return function reviver(
    this: unknown,
    _key: string,
    node: unknown,
    context?: JsonSourceContext,
  ): unknown {
    if (typeof node !== 'number' || context?.source === undefined) return node
    const jvmText = jacksonNumberText(context.source)
    if (jvmText === null) return node
    // 两种写法一致 → 普通数字（保住所有数值判据）；不一致 → 让序列化写 JVM 的那一串。
    if (JSON.stringify(node) === jvmText) return node
    return raw(jvmText)
  }
}

/** 数字 token 是不是「整数写法」（无小数点、无指数）。 */
const INTEGER_TOKEN = /^-?\d+$/

/**
 * JSON 原文里的数字 token → **JVM 写出的那一串**；不是合法数字时给 `null`。
 *
 * - 整数写法：按十进制写法原样（`Long` / `BigInteger` 都是精确的，不经过 double）；
 * - 小数 / 指数写法：先 `Number()` 再 {@link javaDoubleText}。
 */
export function jacksonNumberText(token: string): string | null {
  if (INTEGER_TOKEN.test(token)) return token === '-0' ? '0' : token
  const value = Number(token)
  if (!Number.isFinite(value)) return null
  return javaDoubleText(value)
}

/**
 * `java.lang.Double.toString(double)` 的逐字节等价物。
 *
 * 判据（JDK 规范 + 实测 `wt_tele_probe`）：
 *
 * | 区间 | 写法 | 例 |
 * | --- | --- | --- |
 * | `0` | `0.0` / `-0.0` | |
 * | `1e-3 <= \|d\| < 1e7` | 十进制，**至少一位小数** | `100.0`、`2.5`、`0.001` |
 * | 其余 | 科学计数法：`d.dddE±e`，**大写 E、无前导零、至少一位小数** | `1.0E-7`、`1.0E7` |
 *
 * 有效位取**最短往返表示**（`toExponential()` 无参就是它），与 JDK 的
 * `Double.toString` 是同一个算法族 —— 两边的数在 double 上相同，最短表示就相同。
 */
export function javaDoubleText(value: number): string {
  if (Number.isNaN(value)) return 'NaN'
  if (value === Infinity) return 'Infinity'
  if (value === -Infinity) return '-Infinity'
  if (value === 0) return Object.is(value, -0) ? '-0.0' : '0.0'
  const sign = value < 0 ? '-' : ''
  // `toExponential()` 无参 = 最短往返表示，形如 `1.2345678901234567e+0` / `1e-7`。
  const [mantissa = '', exponentPart = '0'] = Math.abs(value).toExponential().split('e')
  const digits = mantissa.replace('.', '')
  const exponent = Number(exponentPart)
  // `1e-3 <= |d| < 1e7` 等价于 `-3 <= exponent < 7`（digits 的首位是 10^exponent 位）。
  if (exponent >= -3 && exponent < 7) {
    const integerLength = exponent + 1
    if (integerLength <= 0) {
      return `${sign}0.${'0'.repeat(-integerLength)}${digits}`
    }
    if (digits.length <= integerLength) {
      // 整数值：JDK 仍带一位小数（`100.0` 而不是 `100`）。
      return `${sign}${digits}${'0'.repeat(integerLength - digits.length)}.0`
    }
    return `${sign}${digits.slice(0, integerLength)}.${digits.slice(integerLength)}`
  }
  const fraction = digits.length > 1 ? digits.slice(1) : '0'
  return `${sign}${digits.slice(0, 1)}.${fraction}E${exponent}`
}
