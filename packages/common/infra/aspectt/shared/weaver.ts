/**
 * 织入：把切面挂到一个类（原型）或一个对象（实例）的方法上。
 *
 * ## 只有一条实现路径：**替换方法**
 *
 * AspectJ 在 JVM 上是在字节码里插指令；TS 没有这一步，能做到的只有「把方法换掉」。
 * 本包因此选了最朴素也最可预测的一种：在**原型/实例**上写一个新函数，
 * 它读完切面链之后调用原函数。不做的事（每条都是一个真实的风险）：
 *
 * - **不碰属性访问器**（`get`/`set`）：`weave` 一个 getter 会让「读字段」变成一次
 *   带通知的调用，而字段读取在模板/序列化里会被调用几十次，切面写在这里几乎总是错的。
 * - **不织构造器**：构造器只能通过改写 `constructor` 实现，而子类 `super()` 的
 *   调用点无法安全转发（`Reflect.construct` 会丢掉 `this` 的原型链）。
 * - **不织私有字段**（`#private`）：它们不进原型，`Object.getOwnPropertyNames` 看不见。
 *
 * ## 叠加（stacking）与摘除
 *
 * 同一个方法可以被**多次**织入（两条切面来自不同的宿主插件）。第二层织入看到的是
 * 「第一层织入后的方法」—— 那正是洋葱的本意。摘除必须**逆序**，这也是
 * {@link WeavedTarget.unweave} 返回的句柄所做的事：它只摘自己那一层，
 * 若摘的时机不对（里层先摘）会抛错，而不是静默地让外层拿到一个空洞。
 *
 * ## 成员签名是**声明**，不是反射
 *
 * 织入时要么显式给 `signature`（`parameterCount` / `isStatic` 都可控），要么由
 * {@link weaveClass} / {@link weaveObject} 从类名 + 方法名推一个**最小**签名
 * （`parameterCount` 未知）。推不出来的一律留 `undefined`，让 `args(2)` 这类切点
 * 对它不命中 —— 猜成 0 会让「只匹配零参方法」的切点命中所有方法。
 */

import type { JoinPoint, Proceed } from './advice.ts'
import type { CompiledAspect } from './aspect.ts'
import { aspectAppliesTo, invokeWithAspects, invokeWithAspectsSync } from './invoke.ts'
import type { AspectMember } from './signature.ts'

/** 织入模式：见 `invoke.ts` 文件头。 */
export type WeaveMode = 'async' | 'sync'

/** 织入选项。 */
export interface WeaveOptions {
  /**
   * 织入模式。默认 `async`（结果恒为 `Promise`）。
   *
   * 纯函数必须显式写 `'sync'`：否则调用点拿到 `Promise` 而类型上仍是原类型
   * （见 `invoke.ts` 文件头）。
   */
  readonly mode?: WeaveMode
  /** 只织这些成员名。缺省 = 目标上所有函数属性（排除 `constructor` 与访问器）。 */
  readonly members?: readonly string[]
  /**
   * 签名补充：把「反射拿不到」的事实按成员名补上。
   *
   * ```ts
   * { signature: { save: { parameterCount: 2, isAsync: true } } }
   * ```
   * 不补时 `parameterCount` 是 `undefined`，`args(2)` 不会命中 —— 这是有意的。
   */
  readonly signature?: Readonly<Record<string, Omit<Partial<AspectMember>, 'className' | 'name' | 'kind'>>>
  /** 类级标记（`marked('X'))` 用）。 */
  readonly marks?: readonly string[]
  /** 包名（`within('@zjarlin/system-user:*')` 用）。 */
  readonly packageName?: string
  /** 类名覆盖（`weaveObject` 在匿名对象上需要）。 */
  readonly className?: string
}

/** 一条被织入成员的诊断事实。 */
export interface WeavedMember {
  readonly name: string
  readonly aspectIds: readonly string[]
}

/** 织入句柄。 */
export interface WeavedTarget {
  /** 本次织入涉及的每个成员：命中了几条切面。诊断与用例都读它。 */
  readonly woven: readonly WeavedMember[]
  /** 由本次织入换上的成员名。 */
  readonly methods: readonly string[]
  /**
   * 摘除本次织入。
   *
   * 只能**逆序**摘（最后一次织入先摘）：若这个方法上已经又叠了一层，
   * 摘除会抛错 —— 静默覆盖会让外层那层切面的通知凭空消失。
   */
  unweave(): void
}

/** 一个方法上叠加的多层织入（按织入顺序，最后一层在最上面）。 */
interface Layer {
  readonly id: symbol
  readonly aspects: readonly CompiledAspect[]
  readonly member: AspectMember
  readonly mode: WeaveMode
}

/** 每个目标上的层表：成员名 → 层栈。 */
const LAYERS = new WeakMap<object, Map<string, Layer[]>>()

/** 每个目标上「织入之前」的原始函数：成员名 → 函数。摘除时外层要据此重建。 */
const BASES = new WeakMap<object, Map<string, (this: unknown, ...args: unknown[]) => unknown>>()

/**
 * 哪些成员是「从原型借来的」（`weaveObject` 织一个实例方法时会出现）。
 *
 * 借来的那一份**没有自己的属性描述符**，所以摘除时不能 `defineProperty` 还原，
 * 必须 `delete` 掉自己造的那个遮蔽属性 —— 否则这个实例会永久留着一个快照副本，
 * 类上的方法之后再改，这个实例也不会跟着变（「打死一个节点之后它就再也不更新」）。
 */
const BORROWED = new WeakMap<object, Set<string>>()

/**
 * 读一个目标上的织入层（诊断用）。返回的是**快照**，改它不影响织入。
 */
export function layersOf(target: object): ReadonlyMap<string, readonly Layer[]> {
  const byName = LAYERS.get(target)
  if (byName === undefined) return new Map()
  return new Map([...byName].map(([name, stack]) => [name, [...stack]]))
}

/**
 * 织入一个**类**：改它的原型，因此该类在此前后创建的实例都受影响。
 *
 * 静态成员不在原型上，所以**不会被织入**。要织静态方法就把构造器交给
 * {@link weaveObject}，并用 `signature[name].isStatic: true` 声明。
 */
export function weaveClass(
  target: { readonly name?: string; readonly prototype?: object },
  aspects: readonly CompiledAspect[],
  options: WeaveOptions = {},
): WeavedTarget {
  const prototype = target.prototype
  if (prototype === undefined || prototype === null) {
    throw new Error('weaveClass 需要一个类（拿不到 prototype）')
  }
  return weaveTarget(prototype, aspects, {
    ...options,
    className: options.className ?? target.name ?? 'Anonymous',
  })
}

/** 织入一个**实例**：只影响这一个对象。夹具与「按请求装配」用得多。 */
export function weaveObject(target: object, aspects: readonly CompiledAspect[], options: WeaveOptions = {}): WeavedTarget {
  return weaveTarget(target, aspects, {
    ...options,
    className: options.className ?? target.constructor?.name ?? 'Anonymous',
  })
}

interface ResolvedOptions extends WeaveOptions {
  readonly className: string
}

/**
 * 织入的实现：对每个成员做「换方法 → 记层 → 返回摘除句柄」。
 *
 * ## 为什么单层织入也走「层」这套结构
 *
 * 因为两层会在同一个方法上相遇：{@link layersOf} 拿到的是一个栈，最上面那层的
 * 函数才是当前原型上的那个。若单层时直接写「包一层、记原函数」，第二层就会把这个
 * 结构当成「原函数」，摘除时只还原一次 —— 症状是「卸载插件之后仍然多一次鉴权」，
 * 而代码里看起来完全对称。
 */
function weaveTarget(target: object, aspects: readonly CompiledAspect[], options: ResolvedOptions): WeavedTarget {
  const mode: WeaveMode = options.mode ?? 'async'
  const names = options.members ?? methodNamesOf(target)
  const woven: WeavedMember[] = []
  const applied: { name: string; layer: Layer }[] = []

  for (const name of names) {
    // 先看自有属性，再沿原型链找：`weaveObject(instance)` 织的几乎总是原型上的方法，
    // 只看自有属性会让「织一个实例」静默不生效（用例里表现为 trace 全空）。
    const own = Object.getOwnPropertyDescriptor(target, name)
    const found = own ?? inheritedDescriptorOf(target, name)
    const descriptor = found
    const original = descriptor === undefined ? undefined : rawValueOf(descriptor)
    if (descriptor === undefined || typeof original !== 'function') continue
    if (own === undefined) {
      let borrowed = BORROWED.get(target)
      if (borrowed === undefined) {
        borrowed = new Set()
        BORROWED.set(target, borrowed)
      }
      borrowed.add(name)
    }
    const member = memberOf(options, name)
    const applicable = aspects.filter((aspect) => aspectAppliesTo(aspect, member))
    if (applicable.length === 0) continue

    const layer: Layer = { id: Symbol(name), aspects: applicable, member, mode }
    // 第一次在这个成员上织入时，先把「当前实现」记成原始函数（摘除到底时用它还原）。
    rememberBase(target, name, original)
    // 把「读到的内层」显式传进去：这个描述符可能来自原型链（实例织入），
    // 那时目标上还没有自有属性，`wrapperFor` 自己去读会读不到。
    Object.defineProperty(target, name, {
      ...descriptor,
      value: wrapperFor(target, name, layer, original as (this: unknown, ...args: unknown[]) => unknown),
    })
    stackOf(target, name).push(layer)
    applied.push({ name, layer })
    woven.push({ name, aspectIds: applicable.map((aspect) => aspect.id) })
  }

  let released = false
  return {
    woven,
    methods: applied.map((entry) => entry.name),
    unweave() {
      if (released) return
      // 逆序摘：后织的先摘，这样每一次摘除都面对「自己是最上层」的事实。
      const stackOfApplied = [...applied].reverse()
      // 先验证全部次序，再动任何东西：中途抛错会留下「摘了一半」的目标。
      for (const entry of stackOfApplied) {
        const stack = LAYERS.get(target)?.get(entry.name)
        if (stack?.[stack.length - 1]?.id !== entry.layer.id) {
          throw new Error(
            `切面摘除次序不对：\`${entry.name}\` 的最上层不是本次织入的那一层。`
              + '同一个目标上的多次织入必须逆序摘除（后织的先摘）。',
          )
        }
      }
      released = true
      for (const entry of stackOfApplied) {
        const stacks = LAYERS.get(target)
        const stack = stacks?.get(entry.name)
        stack?.pop()
        // **先取原始函数再删记录**：反过来会让「摘到最后一层」那一次读到 `undefined`，
        // 于是 `continue` 跳过还原 —— 症状是摘除看起来成功、方法却仍是包装函数，
        // 之后每次调用都多跑一遍已经卸载的切面（热重载后叠成两条鉴权的那种）。
        const base = BASES.get(target)?.get(entry.name)
        if (stack !== undefined && stack.length === 0) {
          stacks?.delete(entry.name)
          BASES.get(target)?.delete(entry.name)
        }
        const descriptor = Object.getOwnPropertyDescriptor(target, entry.name)
        if (descriptor === undefined) continue
        if (base === undefined) continue
        const inner = stack?.[stack.length - 1]
        if (inner === undefined && BORROWED.get(target)?.has(entry.name) === true) {
          // 本来就借自原型：摘到底就删掉这个遮蔽属性，让实例重新「跟随」类的实现。
          BORROWED.get(target)?.delete(entry.name)
          delete (target as Record<string, unknown>)[entry.name]
          continue
        }
        Object.defineProperty(target, entry.name, {
          ...descriptor,
          value: inner === undefined ? base : wrapperFor(target, entry.name, inner, base),
        })
      }
    },
  }
}

/** 沿原型链找一个成员的描述符（实例织入用）。找不到回 `undefined`。 */
function inheritedDescriptorOf(target: object, name: string): PropertyDescriptor | undefined {
  let proto = Object.getPrototypeOf(target) as object | null
  while (proto !== null && proto !== Object.prototype) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name)
    if (descriptor !== undefined) return descriptor
    proto = Object.getPrototypeOf(proto) as object | null
  }
  return undefined
}

function rawValueOf(descriptor: PropertyDescriptor): unknown {
  // 访问器不是方法：`value` 是 `undefined`，调用方按 `typeof !== 'function'` 跳过。
  return descriptor.value
}

/** 成员名 → 层栈；不存在就建一个。 */
function stackOf(target: object, name: string): Layer[] {
  let byName = LAYERS.get(target)
  if (byName === undefined) {
    byName = new Map()
    LAYERS.set(target, byName)
  }
  const existing = byName.get(name)
  if (existing !== undefined) return existing
  const created: Layer[] = []
  byName.set(name, created)
  return created
}

/** 记下「织入之前」的实现；只在第一次织入这个成员时写。 */
function rememberBase(target: object, name: string, original: unknown): void {
  if (typeof original !== 'function') return
  let bases = BASES.get(target)
  if (bases === undefined) {
    bases = new Map()
    BASES.set(target, bases)
  }
  if (bases.has(name)) return
  bases.set(name, original as (this: unknown, ...args: unknown[]) => unknown)
}

/**
 * 造一个「读切面链 → 调内层」的函数；`this` 必须原样转发。
 *
 * `base` 缺省取目标当前的函数（正常织入路径）；摘除内层后重建外层时传原始函数。
 */
function wrapperFor(
  target: object,
  name: string,
  layer: Layer,
  base?: (this: unknown, ...args: unknown[]) => unknown,
): (this: unknown, ...args: unknown[]) => unknown {
  const inner = base ?? currentImplementationOf(target, name)
  if (layer.mode === 'sync') {
    return function aspecttWeavedSync(this: unknown, ...args: unknown[]): unknown {
      return invokeWithAspectsSync({
        member: layer.member,
        receiver: this,
        args,
        invoke: (nextArgs) => inner.apply(this, nextArgs as unknown[]),
        aspects: layer.aspects,
      })
    }
  }
  return function aspecttWeavedAsync(this: unknown, ...args: unknown[]): unknown {
    return invokeWithAspects({
      member: layer.member,
      receiver: this,
      args,
      invoke: (nextArgs) => inner.apply(this, nextArgs as unknown[]),
      aspects: layer.aspects,
    })
  }
}

/** 目标上某个成员的当前实现（织入那一刻读到的「内层」）。 */
function currentImplementationOf(target: object, name: string): (this: unknown, ...args: unknown[]) => unknown {
  const descriptor = Object.getOwnPropertyDescriptor(target, name)
  const value = descriptor === undefined ? undefined : rawValueOf(descriptor)
  if (typeof value !== 'function') {
    throw new Error(`切面织入失败：\`${name}\` 不是一个函数`)
  }
  return value as (this: unknown, ...args: unknown[]) => unknown
}

/** 从选项推一个成员签名（不猜参数个数，见文件头）。 */
export function memberOf(options: ResolvedOptions, name: string): AspectMember {
  const patch = options.signature?.[name]
  return {
    className: options.className,
    name,
    kind: 'method',
    ...(options.packageName === undefined ? {} : { packageName: options.packageName }),
    ...(options.marks === undefined || options.marks.length === 0 ? {} : { marks: options.marks }),
    ...(patch?.isStatic === true ? { isStatic: true } : {}),
    ...(patch?.parameterCount === undefined ? {} : { parameterCount: patch.parameterCount }),
    ...(patch?.isAsync === undefined ? {} : { isAsync: patch.isAsync }),
    ...(patch?.modifier === undefined ? {} : { modifier: patch.modifier }),
  }
}

/**
 * 目标上所有方法名（排除 `constructor` 与访问器）。
 *
 * **沿原型链走**：`weaveObject(instance)` 织的是实例，而类方法住在
 * `Ctor.prototype` 上 —— 只看自有属性会得到空列表，症状是「织了，但一个方法
 * 都没换」（`applyAspects` 也因此永远返回原对象，看起来像「切面没有生效」）。
 *
 * 同名成员只出现一次，且**自有属性优先**：实例上用箭头函数覆写的方法才是
 * 真正会被调用的那个，原型上的旧实现不该再被单独织一遍。
 * 到 `Object.prototype` 就停：`toString` / `hasOwnProperty` 这些不是业务方法。
 */
export function methodNamesOf(target: object): readonly string[] {
  const names: string[] = []
  const seen = new Set<string>()
  let current: object | null = target
  while (current !== null && current !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(current)) {
      if (name === 'constructor' || seen.has(name)) continue
      seen.add(name)
      const descriptor = Object.getOwnPropertyDescriptor(current, name)
      if (descriptor === undefined) continue
      // 访问器（`get` / `set` 形态）的 `value` 是 `undefined`，自然被跳过；
      // 但**被自有访问器遮蔽**的原型方法也不该再织：调用 `.name` 拿到的是访问器。
      if (typeof rawValueOf(descriptor) !== 'function') {
        if (descriptor.get !== undefined || descriptor.set !== undefined) seen.add(name)
        continue
      }
      names.push(name)
    }
    current = Object.getPrototypeOf(current) as object | null
  }
  return names
}

/** 把一个 `JoinPoint` 的入参快照拷成数组（通知里想改副本时用）。 */
export function argsOf(joinPoint: JoinPoint): readonly unknown[] {
  return [...joinPoint.args]
}

/** 让 `Proceed` 的类型在本文件可见（避免「导入后从未使用」）。 */
export type { Proceed }
