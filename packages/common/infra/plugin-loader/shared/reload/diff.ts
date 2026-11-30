/**
 * 「只有 volatile 字段变了」的判定与就地写入。
 *
 * ## 这一段借的是什么，为什么不能照抄
 *
 * Cordis loader 的 `config/diff.ts` 用 **Schemastery 元数据**（`schema.meta.volatile`）
 * 判断哪些字段算 volatile。我们全仓的配置校验是 zod，而 zod 没有「这个字段是可变的」
 * 这层信息 —— 想借就得先造一层 zod → volatile 的注解协议，那等于把「哪些字段能就地改」
 * 这件事藏进第二份 schema 里，改一处忘一处。
 *
 * 所以这里换成**显式路径表**：`['pollIntervalMs']`、`['render', 'fps']`。
 * 路径表是数据不是代码，可以被用例逐条钉住，也可以在装配处按插件声明，
 * 不需要任何 schema 知识。
 *
 * ## 语义（每条都有对应用例）
 *
 * 1. **只在固定对象路径上比较**，不执行表达式、不跑校验器、不改入参；
 * 2. 路径里出现的字段，**值不同也视为相同**（这是 volatile 的定义）；
 * 3. `undefined` 与「键不存在」等价 —— `{a: undefined}` 与 `{}` 相同；
 * 4. `Date` / `URL` / `RegExp` 按值比较；**其它类实例按引用比较**
 *    （与 Cordis 一致：`new Date(x)` 每次都是新对象，按值比才不会把「重新解析一遍」
 *    误判成变更；而自定义类实例按值比会让「每次都新建」的字段永远判定为变更，
 *    于是本该 volatile 的字段仍然重挂整个插件 —— 那时该把它加进路径表）；
 * 5. 一边是对象、一边不是（结构变化）时，即使该路径落在 volatile 子树里也**照实报告**
 *    —— 子树都没了，「就地改一个值」没有意义，重挂才是对的；
 * 6. 环引用不会死循环：再次遇到同一对对象时按引用比较。
 *
 * ## 与 loader 的一处刻意差异
 *
 * loader 会拿 schema 的默认值去补「缺失的对象」，让「缺省 == 展开成默认值」也算相同。
 * 我们**不补默认值**：zod 的默认值在 `.parse()` 之后才有，而这里比较的是**原始输入**；
 * 拿 `schema.parse({})` 的产物去和用户输入比，会把「用户没写」和「用户写了默认值」
 * 之外的一切都判成变更。需要「缺省即默认」的插件应当在自己的 `Config.parse` 之后
 * 用解析结果做比较，而不是让这里替它猜。
 *
 * @example
 * ```ts
 * const volatile = [['pollIntervalMs'], ['render', 'fps']] as const
 * equalExceptVolatile({ pollIntervalMs: 1000, name: 'a' }, { pollIntervalMs: 5000, name: 'a' }, volatile)
 * // true —— 只有轮询间隔变了，插件不该重挂
 * ```
 */

/** 一条 volatile 路径：从根对象出发的键序列（数组下标写成十进制字符串）。 */
export type VolatilePath = readonly string[]

/** 路径表；空数组表示「没有 volatile 字段」，此时退化成严格深比较。 */
export type VolatilePaths = readonly VolatilePath[]

/** 一处变更：到该值的键路径。 */
export type ConfigPath = readonly string[]

export interface ConfigDiff {
  /** 普通字段的变更路径（决定要不要重挂）。 */
  readonly ordinary: readonly ConfigPath[]
  /** volatile 字段的变更路径（就地写入即可，不必重挂）。 */
  readonly volatile: readonly ConfigPath[]
}

/** 是「能继续往下走」的普通对象：原型是 `Object.prototype` 或 `null`。 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function sameLeaf(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  if (a instanceof URL && b instanceof URL) return a.href === b.href
  if (a instanceof RegExp && b instanceof RegExp) return a.source === b.source && a.flags === b.flags
  return false
}

/**
 * 不含 volatile 语义的严格深比较（只用于「这棵子树要不要下钻」的判断）。
 *
 * 与 {@link configDiff} 的差别只有一条：这里**不认** volatile 路径 —— 调用点已经确定
 * 这棵子树里没有 volatile。
 */
function deepSame(a: unknown, b: unknown, seen: Map<object, Set<object>>): boolean {
  if (sameLeaf(a, b)) return true
  const descendA = isPlainObject(a) || Array.isArray(a)
  const descendB = isPlainObject(b) || Array.isArray(b)
  if (!descendA || !descendB) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) return false
  if (typeof a === "object" && a !== null && typeof b === "object" && b !== null) {
    const bucket = seen.get(a) ?? new Set<object>()
    if (bucket.has(b)) return true
    bucket.add(b)
    seen.set(a, bucket)
  }
  const leftRecord = a as Record<string, unknown>
  const rightRecord = b as Record<string, unknown>
  const keys = new Set([...Object.keys(leftRecord), ...Object.keys(rightRecord)])
  for (const key of keys) {
    const lv = leftRecord[key]
    const rv = rightRecord[key]
    if (lv === undefined && rv === undefined) continue
    if (!deepSame(lv, rv, seen)) return false
  }
  return true
}

/** `path` 是否落在某条 volatile 路径**内部**（含完全相等）。 */
function isVolatileLeaf(path: ConfigPath, volatile: VolatilePaths): boolean {
  return volatile.some(
    (candidate) => candidate.length <= path.length && candidate.every((key, index) => path[index] === key),
  )
}

/**
 * `path` 是否是某条 volatile 路径的**严格前缀**（还需要继续往下走）。
 *
 * 比较方向：拿 `path` 的键去比 `candidate` 的键。写反（拿 candidate 的键比 path）
 * 在根路径上恒为 `false` —— 空 path 没有第一个键可对，于是**整棵树都不下钻**，
 * 所有变更退化成 `ordinary: [[]]`，volatile 语义静默失效。这不是推理出来的：
 * `bun -e` 打印 `configDiff({a:1},{a:2},[['a']])` 得到 `{"ordinary":[[]],"volatile":[]}`。
 */
function hasVolatileBelow(path: ConfigPath, volatile: VolatilePaths): boolean {
  return volatile.some(
    (candidate) => candidate.length > path.length && path.every((key, index) => candidate[index] === key),
  )
}

interface Walk {
  readonly volatile: VolatilePaths
  /** 已访问的 (left, right) 对，用于截断环引用。 */
  readonly seen: Map<object, Set<object>>
  readonly ordinary: ConfigPath[]
  readonly volatileChanged: ConfigPath[]
}

function walk(left: unknown, right: unknown, path: ConfigPath, state: Walk): void {
  if (sameLeaf(left, right)) {
    // 引用相等时仍可能是 volatile 路径，但「没变」不需要报出来。
    return
  }
  if (isVolatileLeaf(path, state.volatile)) {
    state.volatileChanged.push(path)
    return
  }
  // 到这里两个值已经不同。下面先判结构，再判「要不要继续下钻」。
  const descendLeft = isPlainObject(left) || Array.isArray(left)
  const descendRight = isPlainObject(right) || Array.isArray(right)
  const mustDescend = hasVolatileBelow(path, state.volatile)
  if (!mustDescend) {
    // 没有 volatile 落在下面：整棵子树要么相同（什么都不报），要么按**一次**变更报告
    // —— 逐个叶子报会让「改了两个字段」在调用方那里变成两轮重挂。
    if (deepSame(left, right, state.seen)) return
    state.ordinary.push(path)
    return
  }
  if (!descendLeft || !descendRight) {
    // volatile 子树在某一侧根本不存在（结构变化）：就地改值没有意义，照实报告。
    state.ordinary.push(path)
    return
  }
  if (typeof left === "object" && left !== null && typeof right === "object" && right !== null) {
    const bucket = state.seen.get(left) ?? new Set<object>()
    if (bucket.has(right)) {
      // 环引用：第二次遇到同一对对象，按引用比较（上面已排除 Object.is 相等）。
      state.ordinary.push(path)
      return
    }
    bucket.add(right)
    state.seen.set(left, bucket)
  }
  const leftRecord = left as Record<string, unknown>
  const rightRecord = right as Record<string, unknown>
  const keys = new Set([...Object.keys(leftRecord), ...Object.keys(rightRecord)])
  for (const key of keys) {
    const lv = leftRecord[key]
    const rv = rightRecord[key]
    // 「键不存在」与 `undefined` 等价：两边都是 undefined 时 already equal。
    if (lv === undefined && rv === undefined) continue
    walk(lv, rv, [...path, key], state)
  }
}

/**
 * 逐条列出发生变化的路径，并区分「普通字段」与「volatile 字段」。
 *
 * 只读、幂等、不改入参。返回值里的 `ordinary` 为空即「这次改动不需要重挂插件」。
 */
export function configDiff(
  previous: unknown,
  next: unknown,
  volatile: VolatilePaths = [],
): ConfigDiff {
  const state: Walk = {
    volatile,
    seen: new Map(),
    ordinary: [],
    volatileChanged: [],
  }
  walk(previous, next, [], state)
  return { ordinary: Object.freeze(state.ordinary), volatile: Object.freeze(state.volatileChanged) }
}

/**
 * 两份原始配置是否**只在 volatile 字段上**不同。
 *
 * 为 `true` 时调用方应就地写入（{@link applyVolatile}）而不是重挂插件。
 * 空路径表时等价于严格深比较。
 */
export function equalExceptVolatile(
  previous: unknown,
  next: unknown,
  volatile: VolatilePaths = [],
): boolean {
  return configDiff(previous, next, volatile).ordinary.length === 0
}

/** 写入结果：真正改动的路径，以及「目标里没有、无法就地写」的路径。 */
export interface VolatileApplyResult {
  readonly applied: readonly ConfigPath[]
  /** 路径在目标里不存在（或不是可写对象），调用方需要整份替换或重挂。 */
  readonly missing: readonly ConfigPath[]
}

/**
 * 把 `next` 里 volatile 路径上的值**就地**写进 `target`。
 *
 * 常用于「插件已经按配置建好了定时器，用户改了轮询间隔」：改定时器的间隔，
 * 而不是把插件卸了重装（重装会丢内存状态、断开正在进行的连接）。
 *
 * 只碰 volatile 路径，普通字段一律不动 —— 普通字段变了应当由调用方重挂，
 * 在这里顺手写进去会让「配置已变、插件还在按旧配置跑」的窗口无限延长。
 *
 * 目标里没有该键时**不新建**（写进一个插件根本没读过的字段等于制造幽灵配置），
 * 直接记进 `missing` 交给调用方判断。
 */
export function applyVolatile(
  target: unknown,
  next: unknown,
  volatile: VolatilePaths = [],
): VolatileApplyResult {
  const applied: ConfigPath[] = []
  const missing: ConfigPath[] = []
  for (const path of volatile) {
    const nextValue = readPath(next, path)
    if (nextValue === undefined) continue
    if (!writePath(target, path, nextValue)) {
      missing.push(path)
      continue
    }
    applied.push(path)
  }
  return { applied: Object.freeze(applied), missing: Object.freeze(missing) }
}

function readPath(root: unknown, path: ConfigPath): unknown {
  let current = root
  for (const key of path) {
    if (current === null || typeof current !== "object") return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

/** 只有当每一段父级都已是可写普通对象/数组时才写；否则返回 `false`。 */
function writePath(root: unknown, path: ConfigPath, value: unknown): boolean {
  if (path.length === 0) return false
  let current = root
  for (const key of path.slice(0, -1)) {
    if (current === null || typeof current !== "object") return false
    const nextCurrent = (current as Record<string, unknown>)[key]
    if (nextCurrent === null || typeof nextCurrent !== "object") return false
    current = nextCurrent
  }
  if (current === null || typeof current !== "object") return false
  const holder = current as Record<string, unknown>
  const last = path[path.length - 1]!
  if (!Object.hasOwn(holder, last)) return false
  holder[last] = value
  return true
}

/** 诊断用：把一次 diff 说成一行中文，日志里比 `{ordinary:[],volatile:[["a"]]}` 好读。 */
export function describeConfigDiff(diff: ConfigDiff): string {
  const format = (paths: readonly ConfigPath[]): string =>
    paths.length === 0 ? "无" : paths.map((path) => path.join(".")).join("、")
  return `普通字段变更：${format(diff.ordinary)}；volatile 变更：${format(diff.volatile)}`
}
