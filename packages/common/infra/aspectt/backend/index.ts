/**
 * 面向 DI 容器的织入：把「进程里登记过的切面」应用到**容器产出的单例**上。
 *
 * ## 与 `shared/` 的分工
 *
 * `shared/` 是引擎：表达式、通知链、`weaveClass` / `weaveObject`，不认识容器。
 * 本文件只做三件容器才知道的事：
 *
 * 1. **什么时候**织（容器激活实例的那一刻，而不是模块求值期）；
 * 2. **织几次**（同一个实例重复激活不叠第二层，见 `APPLIED`）；
 * 3. **什么时候摘**（宿主 Fiber 卸载时逆序摘光，热重载不残留）。
 *
 * ## 为什么是「定义属性」而不是 Proxy
 *
 * 两种做法各有代价，本包按判据选：
 *
 * | 做法 | 单次调用 | 私有字段 | 静态成员 | 可摘除 |
 * | --- | --- | --- | --- | --- |
 * | `defineProperty` 换方法（本包） | 直接调用 | ✅ 在实例上 | 走 `weaveObject` | ✅ 逆序摘 |
 * | Proxy 包实例 | 多一层 trap | 需 `receiver = obj` | ❌ 不经过实例 | ❌ 不可摘 |
 *
 * 「可摘除」是这里的关键：本仓的插件可以被卸载、被热重载。Proxy 一旦交给调用方，
 * 就再也拿不回来；而切面的失效形态恰恰是「卸载了但还拦着」（多一次鉴权、多一次审计）。
 *
 * ## 为什么本仓只有一个 AOP 实现
 *
 * `@zjarlin/cordis-ext` 里曾有「标记 + 装饰器 + Proxy」那一套（`@Marked` / `@Around`），
 * 它只能选「类 + 方法名」，且 Proxy 不可摘除 —— 两条都直接违反上面的取舍。
 * 那套代码已经不在仓库里（`git log --all -- '*cordis-ext*aop*'` 为空），
 * 所以**不要把「装饰器版 AOP」再引回来**：新增横切一律用本包。
 */

import { aspectAppliesTo } from '../shared/invoke.ts'
import {
  createAspectRegistry,
  processAspectRegistry,
  type AspectRegistry,
} from '../shared/registry.ts'
import { layersOf, methodNamesOf, weaveObject, type WeavedTarget, type WeaveOptions } from '../shared/weaver.ts'
import type { CompiledAspect } from '../shared/aspect.ts'
import type { AspectMember } from '../shared/signature.ts'

/** 一个实例上的织入记录。 */
interface Applied {
  readonly target: object
  readonly handle: WeavedTarget
  readonly aspectIds: readonly string[]
}

/**
 * 每个实例 → 它的织入记录。
 *
 * `WeakMap` 而不是数组：切面必须能跟着实例一起被回收，否则「卸载了插件之后
 * 老实例还在切面表里」会让一次 GC 之后仍然拦着已经没人引用的对象。
 */
const APPLIED = new WeakMap<object, Applied>()

/** 织入选项；`registry` 缺省是进程级注册表。 */
export interface ApplyAspectsOptions extends WeaveOptions {
  /** 切面来源。缺省 {@link processAspectRegistry}。 */
  readonly registry?: AspectRegistry
  /** 实例所在包名（`@zjarlin/iot-assembly-ui`），`execution(* pkg:Class.m(..))` 用。 */
  readonly packageName?: string
  /** 类名覆盖；缺省取 `instance.constructor.name`，匿名对象必须显式给。 */
  readonly className?: string
}

/** 一次织入的诊断结果：谁被织、命中了哪几条切面。 */
export interface AspectApplication<T> {
  /** 织入后的对象：没有切面命中时**就是入参本身**（判据：`===`）。 */
  readonly value: T
  /** 命中的切面 id（按 `order` 升序）。 */
  readonly aspectIds: readonly string[]
  /** 被换掉的方法名。 */
  readonly methods: readonly string[]
  /**
   * 摘除本次织入。
   *
   * 幂等；但同一实例上的多次织入必须**逆序**摘（`weaveObject` 的同一条规则）。
   */
  unweave(): void
}

/**
 * 把一个实例交给切面。
 *
 * 没有命中任何切面时**零改动**：返回同一个引用，`APPLIED` 里不写记录。
 * 这条判据很重要 —— 它让「没写切面的宿主」的启动路径与引入本包之前逐字节一致
 * （同一条 `===` 判据钉在 `cordis-ext` 的老实现里，迁移期不能丢）。
 *
 * 同一个实例重复调用是幂等的：第二次直接返回第一次的结果，不会叠第二层。
 * 叠层的症状是「热重载后同一次调用跑两遍审计」，而代码里看起来完全正常。
 */
export function applyAspects<T extends object>(instance: T, options: ApplyAspectsOptions = {}): T {
  const existing = APPLIED.get(instance)
  if (existing !== undefined) return existing.target as T

  const registry = options.registry ?? processAspectRegistry
  const aspects = registry.all()
  if (aspects.length === 0) return instance

  const className = options.className ?? instance.constructor?.name ?? 'Anonymous'
  const names = options.members ?? methodNamesOf(instance)
  const probe = names.map((name) => memberProbeOf(instance, options, className, name))
  // 先用签名试一次，避开「一个切面都没有命中却还是换了方法」的开销与诊断噪音。
  if (!probe.some((member) => aspects.some((aspect) => aspectMatches(aspect, member)))) return instance

  const handle = weaveObject(instance, aspects, {
    ...options,
    className,
    ...(options.packageName === undefined ? {} : { packageName: options.packageName }),
  })
  if (handle.woven.length === 0) {
    // 表达式命中了签名但目标上没有可织的方法（例如只命中访问器）：不记记录，保持原对象。
    return instance
  }
  APPLIED.set(instance, {
    target: instance,
    handle,
    aspectIds: [...new Set(handle.woven.flatMap((entry) => entry.aspectIds))],
  })
  return instance
}

/** {@link applyAspects} 的诊断版：返回句柄，可以让宿主自己决定何时摘。 */
export function applyAspectsWithHandle<T extends object>(
  instance: T,
  options: ApplyAspectsOptions = {},
): AspectApplication<T> {
  const existing = APPLIED.get(instance)
  if (existing !== undefined) {
    return {
      value: instance,
      aspectIds: existing.aspectIds,
      methods: existing.handle.methods,
      unweave: () => releaseAspects(instance),
    }
  }
  applyAspects(instance, options)
  const applied = APPLIED.get(instance)
  if (applied === undefined) {
    return { value: instance, aspectIds: [], methods: [], unweave: () => {} }
  }
  return {
    value: instance,
    aspectIds: applied.aspectIds,
    methods: applied.handle.methods,
    unweave: () => releaseAspects(instance),
  }
}

/** 摘除这个实例上的织入；没有记录时是 no-op。 */
export function releaseAspects(instance: object): void {
  const applied = APPLIED.get(instance)
  if (applied === undefined) return
  APPLIED.delete(instance)
  applied.handle.unweave()
}

/** 这个实例当前被哪些切面织着（诊断用）。 */
export function appliedAspectsOf(instance: object): readonly string[] {
  return APPLIED.get(instance)?.aspectIds ?? []
}

/**
 * 一个 Fiber 作用域的切面集合：宿主卸载时一次性摘光。
 *
 * 用途是「插件被卸载」：宿主把 `scope.weave(singleton)` 产生的记录交给本作用域，
 * 卸载时按**逆序**摘（后织的先摘），避免留下「摘了一半」的实例。
 *
 * 不依赖 Cordis 类型：宿主把 `ctx.effect(() => () => scope.releaseAll())` 接上即可。
 * 这样本包对容器、对 Cordis、对 Bun 都没有依赖，理论上也能在浏览器里跑。
 */
export interface AspectApplicationScope {
  weave<T extends object>(instance: T, options?: ApplyAspectsOptions): T
  /** 逆序摘光本作用域织过的全部实例。幂等。 */
  releaseAll(): void
  /** 当前作用域织过的实例数（诊断用）。 */
  size(): number
}

/** 造一个作用域。 */
export function createAspectScope(): AspectApplicationScope {
  const woven: object[] = []
  let released = false
  return {
    weave(instance, options = {}) {
      if (released) {
        throw new Error('切面作用域已经释放：再织入会得到一个永远不会被摘的实例')
      }
      const before = appliedAspectsOf(instance)
      const value = applyAspects(instance, options)
      // 只有本次真的产生了新织入才记账：重复 `weave` 同一个实例是幂等的。
      if (before.length === 0 && appliedAspectsOf(instance).length > 0) woven.push(instance)
      return value
    },
    releaseAll() {
      if (released) return
      released = true
      for (const instance of [...woven].reverse()) releaseAspects(instance)
      woven.length = 0
    },
    size() {
      return woven.length
    },
  }
}

/**
 * 说明一个实例**为什么**被 / 没被织（诊断输出）。
 *
 * 与 `explainPointcut` 的分工：那个解释单条表达式对一个签名，这个把实例上所有方法
 * 与所有切面都摊开。切面失效在生产里没有报错，只能靠这种输出定位。
 */
export function explainApplication(
  instance: object,
  options: ApplyAspectsOptions = {},
): readonly { method: string; aspectIds: readonly string[]; layers: number }[] {
  const className = options.className ?? instance.constructor?.name ?? 'Anonymous'
  const registry = options.registry ?? processAspectRegistry
  const aspects = registry.all()
  const layers = layersOf(instance)
  return (options.members ?? methodNamesOf(instance)).map((name) => ({
    method: name,
    aspectIds: aspects
      .filter((aspect) => aspectMatches(aspect, memberProbeOf(instance, options, className, name)))
      .map((aspect) => aspect.id),
    layers: layers.get(name)?.length ?? 0,
  }))
}

/** 进程级之外再开一份注册表（用例、按请求装配的宿主）。 */
export const createScopedAspectRegistry: () => AspectRegistry = createAspectRegistry

function memberProbeOf(
  instance: object,
  options: ApplyAspectsOptions,
  className: string,
  name: string,
): AspectMember {
  const patch = options.signature?.[name]
  return {
    className,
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

function aspectMatches(aspect: CompiledAspect, member: AspectMember): boolean {
  // 复用 shared 的判据：探针与 `weaveObject` 必须是同一条，否则会出现
  // 「探针说命中、织入说没命中」，`applyAspects` 白白换一遍方法却没有切面在跑。
  return aspectAppliesTo(aspect, member)
}
