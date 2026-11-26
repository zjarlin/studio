import type { ActivationContext } from "./activation.ts";

/**
 * 一处环境来源：每次求值都现读，而不是启动时拍一张快照。
 *
 * 这是本机制与「启动时读一次配置」的关键差别：前端的配置来自登录后的 HTTP
 * （`infra_config` 的 `category='ui'`），角色来自会话，两者在**装配开始时都还不存在**。
 * 拍快照会让 `@ConditionalOnRole` 永远看不到角色；现读则天然正确，
 * 而且登录/刷新权限后再求值也不需要任何人手动通知。
 */
export type ActivationSource = () => Partial<ActivationContext>;

const sources = new Map<string, ActivationSource>();
let snapshot: Partial<ActivationContext> = Object.freeze({});

/**
 * 登记一处环境来源（同名覆盖）。
 *
 * 谁拥有这份知识谁登记：档位由宿主登记一次，配置与会话由 `@zjarlin/ui-kit/di`
 * 登记一次 —— 内核不认识 Vue、配置中心或登录包，只认识「有东西能回答环境问题」。
 */
export function registerActivationSource(
  name: string,
  source: ActivationSource,
): void {
  sources.set(name, source);
}

/** 撤销一处来源；供测试与预览壳复原。 */
export function unregisterActivationSource(name: string): void {
  sources.delete(name);
}

/**
 * 发布一份**静态**快照，与动态来源合并（快照优先，便于测试与一次性覆盖）。
 *
 * 合并而不是替换：后一次发布只补自己知道的那几段，不该把别处登记的档位丢掉。
 */
export function publishActivationContext(
  patch: Partial<ActivationContext>,
): void {
  snapshot = Object.freeze({ ...snapshot, ...patch });
}

/**
 * 组合出当前环境；同名键按「快照 → 后登记的来源」顺序取第一个非 `undefined` 值。
 *
 * 每次调用都重新拼装，调用方拿到的是**当下**的事实。结果不做缓存：
 * 一次装配只求值几十次，而缓存会让「登录后权限变了」这类变化静默失效。
 */
export function activationContext(): ActivationContext {
  const merged: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(snapshot)) {
    if (value !== undefined) merged[key] = value;
  }
  for (const source of sources.values()) {
    for (const [key, value] of Object.entries(source())) {
      if (merged[key] === undefined && value !== undefined) merged[key] = value;
    }
  }
  return merged as ActivationContext;
}

/** 仅供测试复原：清空来源与快照。 */
export function resetActivationContext(): void {
  sources.clear();
  snapshot = Object.freeze({});
}
