/**
 * JSON 文本与 JSON 形状的最小语义集合：解析、判形、剥离前端注入的指令键，
 * 以及「经 `number` 中转会变」的整数字面量原文保真（旁表）。
 *
 * 这里**只放与业务无关的 JSON 能力**，不放「对象必填校验」「布尔默认值」这类
 * 资源定义校验（那属于调用方的领域规则），也不放与 HTTP 错误映射相关的语义
 * （`platformError` 归 `@zjarlin/platform-http`，由调用方决定把解析失败报成哪种错误）。
 *
 * 本包零运行时依赖：Node、Bun、浏览器三边都能直接 import，不需要 Cordis 服务装配套路。
 * 也**禁止**写 `export *`：后续若引入 Cordis 插件入口，其顶层 `name` / `inject` 会被同名导出顶掉。
 */

/**
 * 判断值是否为「JSON 对象」——即普通键值对象，排除 `null`、数组与原始值。
 *
 * 与 `@zjarlin/ui-kit` 的 `isObject`（`Object.prototype.toString` 版）不同：
 * 这里按 `typeof` 判据，只回答「能不能安全地按对象读键」，不做 `[object Object]` 标签匹配，
 * 因此 `Object.create(null)` 这类无原型对象同样为真。前端表单场景不要用本函数替代 `ui-kit`。
 */
export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * 严格解析 JSON 文本，格式非法时抛错。
 *
 * 失败时抛 `Error` 并保留 `cause`（原始 `SyntaxError`），调用方据此决定错误语义：
 * 资源登记损坏可以跳过整条记录，客户端传参非法则映射成参数错误。
 * 本函数**不**返回「解析失败就给回原串」——那种宽松语义在 `@zjarlin/ui-kit` 的 `jsonParse`。
 */
export function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error("JSON 数据格式非法", { cause: error })
  }
}

/**
 * 树里有没有以 `$` 开头的键（任意深度）。
 *
 * 与 {@link stripJsonDirectives} 成对：那条一律**重建**对象树（`Object.fromEntries`），
 * 换掉的是每个容器的身份。而「身份」在某些调用方是有意义的 —— `jsonb` 列的保真写入
 * 靠 `WeakMap<父容器, 槽位 → 原文>`（见 `@zjarlin/platform-http/shared` 的
 * `stringifyJsonPreservingIntegers`），重建出来的容器不在表里，19 位整数就退回舍过的值。
 *
 * 所以调用方的正确做法是：先问这里，**没有**指令键就原样把树交给保真序列化，
 * 有才剥离（那时精度让位给「渲染态字段不落库」，后者是真污染）。
 */
export function hasJsonDirectives(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasJsonDirectives)
  if (!isJsonObject(value)) return false
  return Object.keys(value).some((key) => key.startsWith("$")
    || hasJsonDirectives((value as Record<string, unknown>)[key]))
}

/**
 * 递归剥离以 `$` 开头的键，返回新值，不修改入参。
 *
 * 这些键由前端表格组件注入（`$index`、`$cellEdit`、`$id` 等），属于渲染态而不是业务字段，
 * 落到存储层会污染数据。数组逐项递归，对象逐值递归，其余原始值原样返回。
 */
export function stripJsonDirectives(value: unknown): unknown {
  if (Array.isArray(value)) {
    const stripped = value.map(stripJsonDirectives)
    // 一个元素都没变就交回**同一个数组**（理由见下：身份即保真）
    return stripped.every((item, index) => item === value[index]) ? value : stripped
  }
  if (!isJsonObject(value)) {
    return value
  }
  const entries = Object.entries(value)
  const kept = entries.filter(([key]) => !key.startsWith("$"))
  const stripped = kept.map(([key, item]) => [key, stripJsonDirectives(item)] as const)
  // ## 没有指令键时**必须**交回同一个对象（不是「一样的内容」）
  //
  // 上一版一律 `Object.fromEntries(...)`，等于把整棵树重建一遍。`jsonb` 列的保真
  // 写入靠的是 `WeakMap<父容器, 槽位 → 原文>`（`stringifyJsonPreservingIntegers`），
  // 重建出来的容器不在那张表里 —— 于是「表里存着 `2121000000000000009`」在
  // **没有**任何 `$index` 的正常提交上也会被写成 `…000`。而前端表格的动态子表
  // 几乎每次提交都带 `$index`，那些行恰好落在「有指令键」那一支。
  //
  // 现在只在**真的有东西要剥**（本层删了键，或某个子树变了）时才重建，
  // 于是没被剥到的子树保持原身份、精度照旧。
  const unchanged = kept.length === entries.length
    && stripped.every(([key, item], index) => key === entries[index]?.[0] && item === entries[index]?.[1])
  return unchanged ? value : Object.fromEntries(stripped)
}

/**
 * JSON 数字 token 的原文保真：解析结果**形状不变**，原文记在旁表里。
 *
 * ## 为什么放在本包
 *
 * 数字原文是 JSON 自身的语义，不属于 HTTP 错误映射，也不认识表或租户；但协议
 * 适配层（MQTT 报文、原始帧推送）与请求体接收层都需要它。放在 HTTP 包里会逼
 * 协议包反向依赖 `@zjarlin/platform-http`，而该包带 `elysia`；放在这里则仍然
 * 是零运行时依赖的纯函数，Node / Bun / 浏览器三边都能用。
 *
 * ## 为什么是旁表，不是值上的标记对象
 *
 * 把 19 位整数换成不透明标记对象（`JSON.rawJSON()` 或自定义类）会翻掉所有
 * 「这个值是不是容器」的判据：全仓大量 `typeof x === 'object'` 判的是协议形状，
 * 标记对它们一律呈现为对象，于是同一份请求体在 JVM 与 TS 上给出不同状态码。
 *
 * 这里让解析结果与朴素解析**完全同形**（19 位整数仍是那个舍过的 `number`），
 * 原文记在 {@link integerTextTable}（`WeakMap<父容器, Map<槽位, 原文>>`）。
 * 谁需要精确值谁就问 {@link exactIntegerTextAt}，谁需要写回原文就走
 * {@link stringifyJsonPreservingIntegers}。
 *
 * 代价是**只有显式查过表的地方**拿到精确值。这比「静默改变全仓类型判据」好：
 * 一个没接上的读取器表现为「这一列仍用舍过的值」（与修复前同症状、可测），
 * 而不是「另一列的协议形状变了」（症状在别处、不可测）。
 *
 * ## 判据的三条
 *
 * 1. token 原文匹配 `^-?\d+$`（`1.0` / `1e21` 不是整数 token，不碰）；
 * 2. `!Number.isSafeInteger(value)`（安全整数经 `number` 中转本来就不变）；
 * 3. 运行期 reviver 拿得到 `context.source`（拿不到就退化成朴素解析 —— 原文已经
 *    没了，不产生一半新形状）。
 */
export function parseJsonPreservingIntegers(text: string): unknown {
  if (!integerTextFidelityAvailable()) return JSON.parse(text)
  return JSON.parse(text, exactIntegerReviver(null))
}

/**
 * 数字 token 的原文索引：`父容器 → 槽位 → 原文`，**所有**数字 token 都记。
 *
 * ## 与旁表（{@link exactIntegerTextAt}）的分工
 *
 * 两者是同一棵树上的两份索引，判据不同：
 *
 * | 索引 | 记什么 | 谁用 |
 * | --- | --- | --- |
 * | 旁表 `integerTextTable` | 只有「经 `number` 中转会变」的整数 token | 落库取值（19 位主键、`jsonb` 内嵌号） |
 * | 本索引 | **每一个**数字 token（`1` / `1.0` / `1e0` / 19 位） | 区分整数字面量与浮点字面量的位置（枚举序号：`{"kind":1}` 收、`{"kind":1.0}` 400） |
 *
 * 为什么不让需要「所有 token」的那一侧自己去 `JSON.parse`：两次解析出来的是
 * **两棵不同的树**，`WeakMap` 的键对不上。所以必须同一次解析、同时交回。
 */
export interface NumberSources {
  /** 父容器 → 槽位 → 原文（数组槽位是**下标字符串**）。 */
  readonly slots: WeakMap<object, ReadonlyMap<string, string>>
  /** 数组父容器（槽位必须能当数组下标用）。 */
  readonly arrays: WeakSet<object>
}

/** {@link parseJsonPreservingIntegers} 的「带原文索引」版本；一次解析、两份索引。 */
export function parseJsonWithNumberSources(text: string): {
  readonly value: unknown
  readonly sources: NumberSources
} {
  const sources: NumberSources = {
    slots: new WeakMap<object, ReadonlyMap<string, string>>(),
    arrays: new WeakSet<object>(),
  }
  if (!integerTextFidelityAvailable()) {
    return { value: JSON.parse(text), sources }
  }
  return { value: JSON.parse(text, exactIntegerReviver(sources)), sources }
}

/**
 * 父容器 → 槽位 → **整数原文**。只有「经 `number` 中转会变」的整数字面量在里面。
 *
 * 键是**父容器引用**（对象或数组），所以整棵树被 GC 掉时索引跟着走，不会泄漏、
 * **也不会跨请求**：这是它比「值 → 原文」那张全局表更硬的地方（后者会把前一个请求
 * 的原文套到后一个请求里恰好舍成同一个 `number` 的字面量上 —— 数据损坏，不是 400）。
 */
const integerTextTable = new WeakMap<object, Map<string, string>>()

/**
 * reviver：只**记录**不安全整数字面量的原文，返回值原样交回。
 *
 * `this` 是**重建后的父容器**、且自底向上调用，所以「父容器 + 槽位」在解析当刻
 * 就能算准：对象槽位是键名（reviver 的 `key`），数组槽位是下标字符串
 * （reviver 的 `key`，不要用 `indexOf` —— 相邻的 19 位编号可能舍成同一个数）。
 */
function exactIntegerReviver(sources: NumberSources | null) {
  return function reviver(
    this: unknown,
    key: string,
    node: unknown,
    context?: JsonSourceContext,
  ): unknown {
    if (typeof node !== 'number') return node
    const source = context?.source
    if (typeof source !== 'string') return node
    const parent = this
    if (parent === null || typeof parent !== 'object') return node
    const slot = key
    if (sources !== null) {
      // 「所有数字 token」那一份：整数字面量判据要用（`1` 与 `1.0` 在值上看不出差别）。
      if (Array.isArray(parent)) sources.arrays.add(parent)
      let all = sources.slots.get(parent)
      if (all === undefined) {
        all = new Map()
        sources.slots.set(parent, all)
      }
      ;(all as Map<string, string>).set(slot, source)
    }
    // 「经 number 会变」的那一份：落库取值要用。判据见
    // {@link parseJsonPreservingIntegers} 上方的三条。
    if (Number.isSafeInteger(node) || !/^-?\d+$/.test(source)) return node
    let slots = integerTextTable.get(parent)
    if (slots === undefined) {
      slots = new Map()
      integerTextTable.set(parent, slots)
    }
    slots.set(slot, source)
    return node
  }
}

/**
 * 把一段**合法的 JSON 数字原文**包成保真标记（`JSON.rawJSON`）。
 *
 * 运行期没有该能力时返回 `null`，调用方应回退到普通值；MQTT 与事件条件都
 * 需要同一份判据，不能各自探测 `JSON.rawJSON`。
 */
export function rawJsonNumber(text: string): unknown | null {
  const factory = (JSON as unknown as { rawJSON?: unknown }).rawJSON
  return typeof factory === 'function' ? (factory as (text: string) => unknown)(text) : null
}

/**
 * 解析 JSON 文本，只把**超出安全整数范围**的整数 token 换成本地保真标记。
 *
 * 与旁表解析同形的好处是不能牺牲现有对象判据，但协议读数需要把单个值继续
 * 穿过工程换算与 JSON 落库，标记能让原文随值移动。浮点与安全整数保持普通
 * `number`，避免把合法写入误判成非数值。
 */
export function parseJsonPreservingUnsafeIntegers(text: string): unknown {
  return JSON.parse(text, function reviver(
    this: unknown,
    _key: string,
    node: unknown,
    context?: JsonSourceContext,
  ): unknown {
    if (typeof node !== 'number' || typeof context?.source !== 'string') return node
    if (!/^-?\d+$/.test(context.source) || Number.isSafeInteger(node)) return node
    return rawJsonNumber(context.source) ?? node
  } as never)
}

/**
 * 「保真数字」标记（`JSON.rawJSON` 的产物）→ **原文 token**。
 *
 * 标记的形状是原型为 `null`、只有一个 `rawJSON` 字符串键的对象。它序列化时
 * 写出裸数字字面量，读回时仍是同一个形状。判据只认这个形状：普通业务对象
 * 即使恰好带 `rawJSON` 键也不会被误认，否则用户存的 JSON 文档会被当成框架元信息。
 *
 * 这个判据放在本包而不是线协议包：浏览器侧的快照、编辑控件与请求层都要用它，
 * 而它们不能把 `platform-wire/backend` 与 `platform-http` 拉进前端产物。
 */
export function jsonTokenText(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  if (Object.getPrototypeOf(value) !== null) return undefined
  if (!Object.prototype.hasOwnProperty.call(value, 'rawJSON')) return undefined
  const raw = (value as { rawJSON?: unknown }).rawJSON
  return typeof raw === 'string' ? raw : undefined
}

/**
 * 从「**解析出来的父容器** + 槽位」取原文 —— 读取器拿精确值的唯一入口。
 *
 * 两个参数正好是大多数读取器已有的东西：`legacyBodyLong(body, 'id')` 的 `body` 与
 * `'id'`、`Object.entries(condition)` 的 `condition` 与键名、数组元素的父数组与下标。
 *
 * ## 为什么没有「只按值反查」的入口（实测否决过）
 *
 * 拿一个裸 `number` 去全局表里查原文，有两条致命性质：**跨请求污染**（前一个请求的
 * 原文套到后一个请求里恰好舍成同一个数的字面量上）与**同树歧义**（两个相距 < 1024
 * 的 19 位编号舍成同一个 `number`）。两条都是**数据损坏**，不是 400。槽位索引
 * 天然没有这两个问题。
 *
 * `undefined` 表示「这个位置不是 19 位整数字面量」—— 调用方必须退回既有判据
 * （`String(value)` / `Math.trunc(value)` / 400），**不要**猜。
 */
export function exactIntegerTextAt(parent: unknown, slot: string | number): string | undefined {
  if (parent === null || typeof parent !== 'object') return undefined
  return integerTextTable.get(parent)?.get(String(slot))
}

/**
 * 把一棵对象树里指定槽位的整数原文复制到目标容器。
 *
 * 用于「按字段投影」：从解析树挑出少数顶层字段拼成新对象时，值本身仍是同一个
 * `number`，但新父容器不在 {@link integerTextTable} 里 —— 直接投影会让 19 位原文
 * 静默退回舍过的值。逐字段调用本函数即可把旁表对齐到新树。
 *
 * 目标容器可以是对象或数组：数组元素的原文同样按「父数组 + 下标」记在旁表里，
 * 重建数组时逐个元素复制即可保住原文。
 *
 * `undefined` 槽位不需要复制：没有值的字段不会写出数字字面量。
 */
export function copyIntegerText(source: unknown, target: object, slot: string | number): void {
  if (source === null || typeof source !== 'object') return
  const original = integerTextTable.get(source)?.get(String(slot))
  if (original === undefined) return
  let slots = integerTextTable.get(target)
  if (slots === undefined) {
    slots = new Map()
    integerTextTable.set(target, slots)
  }
  slots.set(String(slot), original)
}

/**
 * 把「旁表记着原文」的那棵树写成 JSON 文本，**19 位整数还原成原文**。
 *
 * ## 为什么需要它（`JSON.stringify` 会把旁表绕过去）
 *
 * 旁表方案的代价是「形状不变」：`config` / `displayConfig` 这类 `jsonb` 列靠
 * `JSON.stringify(body)` 落库，函数只看得到舍过的 `number`，旁表在这条路上等于不存在。
 * 这里用 `JSON.stringify` 的 replacer 把槽位对上旁表：命中且「朴素写法 ≠ 原文」
 * 时返回 `JSON.rawJSON(原文)`，让 19 位整数按数字字面量写出去（不是字符串 ——
 * `jsonb` 列里类型必须是 number，JVM 侧按 `jsonb_typeof = 'number'` 查询）。
 *
 * ## 边界
 *
 * - 运行期没有 `JSON.rawJSON`（老 Node）→ 回退成 `JSON.stringify(value)`，
 *   与修复前同行为（旁表本来就记不到原文，两者一致）；
 * - 走 replacer 时**不要去查 `toJSON` 过渡对象**：`Date` 之类会被 `toJSON` 换成字符串，
 *   那时 `this` 已经是 `{...}` 的临时对象，旁表查不到 → 原样写。这是正确结果。
 */
export function stringifyJsonPreservingIntegers(value: unknown): string {
  const rawJson = rawJsonFactory()
  if (rawJson === null || !integerTextFidelityAvailable()) {
    return JSON.stringify(value) ?? 'null'
  }
  const text = JSON.stringify(value, function replacer(this: unknown, key: string, node: unknown) {
    if (typeof node !== 'number' || Number.isSafeInteger(node)) return node
    const parent = this
    if (parent === null || typeof parent !== 'object') return node
    const original = integerTextTable.get(parent)?.get(key)
    if (original === undefined) return node
    // 两种写法一致就写普通数字：`rawJSON` 的对象对 `toEqual` / `typeof` 仍是不透明对象，
    // 能在不必要时避免它是没有代价的。
    if (JSON.stringify(node) === original) return node
    return rawJson(original)
  })
  return text ?? 'null'
}

let sourceAvailability: boolean | undefined

/**
 * 请求体解析层是否**真的**记下了原文（判据用）。
 *
 * `false` 表示运行期 reviver 拿不到 `context.source`（老 Node / 老 Bun），
 * 此时旁表恒空、{@link exactIntegerTextAt} 一律 `undefined`（= 与修复前同行为）。
 */
export function integerTextFidelityAvailable(): boolean {
  if (sourceAvailability !== undefined) return sourceAvailability
  // 判据只有一处：拿一个数字试一次。比「有没有 `JSON.rawJSON`」准确 ——
  // 本方案**不需要** `rawJSON`（值不改形状），只需要 reviver 的第三参。
  try {
    let seen: string | undefined
    const probe = (_key: string, node: unknown, context?: JsonSourceContext): unknown => {
      if (typeof node === 'number') seen = context?.source
      return node
    }
    JSON.parse('-1', probe as never)
    sourceAvailability = typeof seen === "string"
  } catch {
    sourceAvailability = false
  }
  return sourceAvailability
}

/** 运行期是否具备 `JSON.rawJSON`（以及 reviver 的 `source` 访问）。 */
export function jsonSourceFidelityAvailable(): boolean {
  return rawJsonFactory() !== null
}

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
