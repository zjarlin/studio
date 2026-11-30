/**
 * `mail.renderTemplate` 的 TS 实现：**纯函数**，无库访问、无容器。
 *
 * ## 上游是什么
 *
 * Kotlin `MailApplicationServiceImpl.renderTemplate()` 调的是
 * `functionExecutor.invoke("mail.renderTemplate", …)`，而那个存储函数的本体住在
 * `V20260902_091000__mail_template_function.sql` 里，语言是 **JEXL**：
 *
 * ```javascript
 * var rendered = input.template == null ? '' : input.template.toString();
 * for (var entry : input.params.entrySet()) {
 *     var text = entry.value == null ? '' : entry.value.toString();
 *     rendered = rendered.replace('$' + '{' + entry.key + '}', text)
 *                        .replace('{' + entry.key + '}', text);
 * }
 * return rendered;
 * ```
 *
 * 三件事必须照抄，否则渲染结果就变了：
 *
 * 1. **`replace(String, String)` 在 JEXL 里映射到 Java 的
 *    `String.replace(CharSequence, CharSequence)`，是「换全部」而不是「换第一个」**
 *    （实测：模板 `T ${name}-${name}` + `{"name":"ZO"}` → `T ZO-ZO`）。
 *    写成 `String.prototype.replace` 只换第一个。
 * 2. **每个参数一轮，同一轮里先 `${k}` 再 `{k}`**。顺序是**可见行为**：模板 `{a}` +
 *    `params` 为 `{"a":"{b}","b":"BB"}`（键序即 JSON 序）时 `a` 先把 `{a}` 换成
 *    `{b}`，同轮的 `{a}` 已无匹配，下一轮 `b` 再把它换成 `BB` → 结果 `BB`。
 *    反过来给出 `{"b":"BB","a":"{b}"}` → `b` 先跑（此时模板里没有 `{b}`），
 *    `a` 后跑把 `{a}` 换成 `{b}` → 结果 `{b}`（**残留**）。
 * 3. **`null` 值渲染成空串**（`entry.value == null ? '' : …`），不是 `"null"`。
 *    而 `params` 的**值**在落到这一步之前已经由 `javaStringOf()` 转成字符串了
 *    （见 `mail-send.ts` 的 `templateParamsOf`），所以这里的 `params` 是
 *    `Record<string, string>`，不会有 `null`。
 *
 * ## 为什么不用正则、不用 `split/join`
 *
 * `split(needle).join(replacement)` 与 Java 的 `replace` 语义**不等价**：
 * 替换文本里含 `needle` 时（`{"a":"{a}"}`）Java 的 `replace` 只扫一遍原文、
 * 不会对替换结果再匹配，而 `split/join` 也是唯一一遍 —— 这条恰好一致。
 * 但 `split` 对空 needle 的行为不同（Java 的 `replace("", x)` 会在每个字符间插入
 * `x`，`split('')` + `join` 也是同样效果）。两者在本用途上一致，但用**手写扫描**
 * 更省心：不依赖任何库的特例，且 `needle` 恒非空（`${` 与 `{` 至少两字符）。
 */
export function renderMailTemplate(
  template: string | null,
  params: Readonly<Record<string, string>>,
): string {
  let rendered = template ?? ''
  for (const [key, text] of Object.entries(params)) {
    rendered = replaceAllLiteral(rendered, `\${${key}}`, text)
    rendered = replaceAllLiteral(rendered, `{${key}}`, text)
  }
  return rendered
}

/**
 * Java `String.replace(CharSequence, CharSequence)` 的字面量全替换。
 *
 * 不调用 `String.prototype.replaceAll`（它要求正则或者必须传全局正则），
 * 也不用 `split/join`（替换文本里出现的 `$&` 之类在这里不特殊，但读代码的人会怀疑）。
 * 手写一遍是最没歧义的：从左到右扫，命中就跳过 needle 长度，结果**不再**参与匹配。
 */
export function replaceAllLiteral(source: string, needle: string, replacement: string): string {
  if (needle.length === 0) return source
  let out = ''
  let index = 0
  for (;;) {
    const hit = source.indexOf(needle, index)
    if (hit < 0) {
      out += source.slice(index)
      return out
    }
    out += source.slice(index, hit) + replacement
    index = hit + needle.length
  }
}

/**
 * Jackson 把**顶层** JSON 值写成 `String` 时的结果。
 *
 * 与 {@link javaToString} 的差别只有 `null`：JEXL 里那句是
 * `entry.value == null ? '' : entry.value.toString()`，所以顶层 `null` 是**空串**；
 * 而容器内部的 `null` 走 `AbstractCollection/AbstractMap.toString()`，是字面量 `null`。
 *
 * 为什么必须自己实现：JS 的 `String(value)` 五条都不同（全部实测）：
 *
 * | JSON 值 | JVM（`params` 落库） | `String(v)` |
 * | --- | --- | --- |
 * | `null` | `""`（空串） | `"null"` |
 * | `1e21` | `"1.0E21"` | `"1e+21"` |
 * | `1E3` | `"1000.0"` | `"1000"` |
 * | `{}` | `"{}"` | `"[object Object]"` |
 * | `[1, 1.0]` | `"[1, 1.0]"` | `"1,1"` |
 * | `{"b":"c","d":null}` | `"{b=c, d=null}"` | `"[object Object]"` |
 * | `true` / `-0` | `"true"` / `"0"` | 同 |
 * | `"007"` | `"007"` | 同（字符串直通） |
 *
 * ## 数字：两条分支，一条已知偏离
 *
 * JSON 数字经 `JSON.parse` 之后一律是 JS `number`（double），而 Jackson 会按
 * **token 有没有小数点/指数**分别读成 `Integer` / `Long` / `BigInteger` / `Double`。
 * 那两个 token 在 JS 侧已经不可区分，所以只能挑一条：
 *
 * - `Number.isInteger(v)` 且 `|v| <= 2^53` → 当成整型，`String(v)`（`1` → `"1"`）；
 * - 其余 → `javaDoubleToString(v)`（`1.5` / `1e21` / 大数走这条）。
 *
 * **已知偏离一**：JSON `1.0` 落库是 `"1.0"`（Double），这里给 `"1"`。
 * 选整数优先是因为真实模板参数里的数字几乎都是计数/编号，`1.0` 这种写法只可能来自
 * 手工构造的请求。
 *
 * **已知偏离二**：超过 2^53 的整数 token（`12345678901234567890`）在 `JSON.parse`
 * 之后已经丢了原文，JVM 的 `BigInteger` 保留全 20 位。要修只能换掉 JSON 解析器
 * （保留原文重跑一遍），成本远大于收益。两条都记在台账。
 */
export function javaStringOf(value: unknown): string {
  if (value === null || value === undefined) return ''
  return javaToString(value)
}

/**
 * Java 的 `toString()` 语义（容器内部递归时用这一份，`null` 是字面量）。
 *
 * 与 {@link javaStringOf} 的分工见那边文件注释。
 */
export function javaToString(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') {
    // 整型 token（见 {@link javaStringOf} 的两条已知偏离）：`2^53` 是 JS 能精确
    // 表达整数的上限，越过去之后 `String(v)` 已经是近似值，走 Double 分支反而更诚实。
    if (Number.isInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) {
      return String(value)
    }
    return javaDoubleToString(value)
  }
  if (Array.isArray(value)) return `[${value.map(javaToString).join(', ')}]`
  if (typeof value === 'object') {
    // Java `AbstractMap.toString()`：`{k=v, k2=v2}`，键值都不加引号、`null` 写字面量。
    const entries = Object.entries(value as Record<string, unknown>)
    return `{${entries.map(([key, item]) => `${key}=${javaToString(item)}`).join(', ')}}`
  }
  return String(value)
}

/**
 * `Double.toString` 的近似实现。
 *
 * 「近似」只有一处：Java 的 `Double.toString` 保证「最短且能唯一恢复」的十进制
 * 表示，JS 的 `toExponential()` 求的也是同一条最短有效数字，两者在有效数字上一致。
 * 差别只在**排版**（Java 在 `|v| >= 1e7` 与 `0 < |v| < 1e-3` 时用科学计数、
 * 大写 `E`、尾数必带小数点、指数不带 `+` 与前导零），那三样在这里显式补齐。
 */
export function javaDoubleToString(value: number): string {
  if (Number.isNaN(value)) return 'NaN'
  if (value === Infinity) return 'Infinity'
  if (value === -Infinity) return '-Infinity'
  if (Object.is(value, -0)) return '0'
  const magnitude = Math.abs(value)
  if (magnitude >= 1e-3 && magnitude < 1e7) {
    const text = String(value)
    return text.includes('.') ? text : `${text}.0`
  }
  // 科学计数：Java 给 `1.0E21` / `1.2345678E7` / `1.0E-7`。
  //
  // **不能**拿 `String(value)` 去拆：JS 的 `String()` 在 `1e-6 <= |v| < 1e21` 区间给
  // 普通十进制（`12345678` → `"12345678"`），而 Java 在 `|v| >= 1e7` 就转科学计数
  // （`"1.2345678E7"`）。所以用 `toExponential()` 强制走到科学计数，再排版。
  const exponential = value.toExponential()
  const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]?\d+)$/.exec(exponential)
  if (match === null) {
    // `toExponential()` 的输出形状固定，走到这里说明运行时不标准。原样返回而不是抛：
    // 渲染一封邮件不该因为数字排版而 500。
    return exponential
  }
  const sign = match[1] ?? ''
  const integerPart = match[2] ?? '0'
  const fractionPart = match[3] ?? ''
  const exponent = String(Number(match[4] ?? '0'))
  const mantissa = fractionPart.length === 0 ? `${integerPart}.0` : `${integerPart}.${fractionPart}`
  return `${sign}${mantissa}E${exponent}`
}
