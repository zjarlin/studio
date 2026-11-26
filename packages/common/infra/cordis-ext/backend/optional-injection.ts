import type { ServiceIdentifier } from 'inversify'

/**
 * 「哪些 provider 被 `@optionalInject` 标过、那几位是哪个 token」的登记表。
 *
 * ## 为什么这张表必须存在（本轮实测出的缺陷，不是优化）
 *
 * `InversifyBackend` / `InversifyUi` 每次 `bindInstance` / `bindClass` 之后都会调
 * `publishDecoratedProviders()`，而那里为了把 provider 投影成 Cordis 服务，
 * 会 `container.get(implementation)` —— 于是**依赖已满足的 provider 立刻被实例化**，
 * 而且是单例（`@Single`）。
 *
 * 对纯 `@inject` 的 provider 这没问题：缺依赖时 `get()` 抛 `BINDING_NOT_FOUND`
 * （`kind === 2`），桥接已经 `continue` 跳过，等下一次绑定再试。
 *
 * 但 `@optionalInject` 的**不会抛** —— 它解析成 `undefined`，`get()` 成功返回，
 * 于是那个单例被**带着 `undefined` 冻住**，之后再绑端口也不回头。实测
 * （`okm252`，宿主真实绑定顺序：先 `GRM_DB`、后可选端口）：
 *
 * ```
 * 绑定 GRM_DB 之后，RuntimeCrud 已被提前实例化 = true，ids = undefined
 * 绑定发号器之后，同一个实例的 ids 仍 = undefined      ← 端口到了，单例没再读
 * ```
 *
 * 生产后果不是「少一个字段」：`ConnectionSettingsService.available` 恒为 `false`，
 * 于是 `/system/database-connection` **永远 404**；`RuntimeCrud` 的 `long` 主键
 * 发号永远缺号。这类症状编译期不红、装配顺序恰好正确的用例里也不红 ——
 * 只有按宿主真实顺序绑定时才现形。
 *
 * ## 判据只用于「敢不敢提前实例化」
 *
 * 这张表**没有**改 Inversify 的可选语义：显式取用（`root.di.useService(X)`）
 * 仍然立刻拿到实例，缺端口时那几位仍是 `undefined`。它只让桥接回答
 * 「这个 provider 现在投影合不合适」：还有可选端口没绑就先不投影，
 * 等那个 token 绑上时（`bindValue` 会再调一次）再投影。
 */
const optionalInjections = new Map<Function, ServiceIdentifier<unknown>[]>()

/** 记下某个实现类的可选注入 token（`optionalInject` 调用，发生在模块求值期）。 */
export function registerOptionalInjection(target: Function, token: ServiceIdentifier<unknown>): void {
  const existing = optionalInjections.get(target)
  if (existing === undefined) {
    optionalInjections.set(target, [token])
    return
  }
  // 同一个类两位都标同一个 token 不常见，但重复登记会让 `filter` 结果看起来像
  // 「两个端口都没绑」—— 去重后错误信息才指向真正缺的那一个。
  if (!existing.includes(token)) existing.push(token)
}

/**
 * 该实现类**还没绑**的可选注入 token。
 *
 * 空数组 = 现在实例化不会把 `undefined` 冻进去。
 */
export function unboundOptionalInjectionsOf(
  implementation: Function,
  isBound: (token: ServiceIdentifier<unknown>) => boolean,
): ServiceIdentifier<unknown>[] {
  const tokens = optionalInjections.get(implementation)
  if (tokens === undefined) return []
  return tokens.filter((token) => !isBound(token))
}
