import type { Context, Plugin as CordisPlugin } from "@deepseek-ai/cordis";
export type { Context as PluginContext } from "@deepseek-ai/cordis";

export type PluginPricingType = "free" | "paid";

export interface PluginPricing {
  readonly type: PluginPricingType;
  readonly productId?: string;
  readonly plan?: string;
  readonly purchaseUrl?: string;
}

export type PluginCategory =
  | "platform"
  | "layout"
  | "system"
  | "business"
  | "integration"
  | "developer";

export const PLUGIN_CATEGORY_LABELS: Readonly<Record<PluginCategory, string>> =
  {
    platform: "平台",
    layout: "布局",
    system: "系统",
    business: "业务",
    integration: "集成",
    developer: "开发工具",
  };

export type PluginEntitlementStatus = "active" | "missing" | "expired";

export interface PluginEntitlement {
  readonly pluginId: string;
  readonly productId: string;
  readonly status: PluginEntitlementStatus;
  readonly plan?: string;
  readonly expiresAt?: string;
}

export interface PluginEntitlementCheckInput {
  readonly pluginId: string;
  readonly productId: string;
  readonly plan?: string;
}

export interface PluginMarketManifest {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category?: PluginCategory;
  readonly publisher?: string;
  readonly version?: string;
  readonly icon?: string;
  readonly downloads?: string;
  readonly rating?: number;
  readonly tags?: readonly string[];
  readonly builtIn?: boolean;
  /**
   * 由宿主编译期生命周期管理：条目只是 `getAll(CompiletimePlugin)` 的投影，
   * 不是市场 Fiber，安装/卸载/授权都无意义。
   */
  readonly hostManaged?: boolean;
  readonly plugin?: CordisPlugin;
  /** 授权成功后才执行的动态插件加载器；付费插件不要把实现直接放到首屏入口。 */
  readonly load?: () => Promise<CordisPlugin>;
  readonly pricing?: PluginPricing;
  readonly config?: unknown;
}

/**
 * 宿主编译期插件在市场上的清单形状。
 *
 * 这些字段本来就随 `CompiletimePlugin` 一起声明（`manifest` 属性），宿主不再为它们
 * 另写一份 `id/name/description`；市场只做结构接收，不反向依赖生命周期契约所在包。
 */
export interface HostPluginManifest {
  /**
   * 已解析好的身份。
   *
   * 宿主投影时传 `plugin.resolvedManifest`（`CompiletimePlugin` 已经把省略的 `id` 解析成
   * `manifest.name`），所以市场这边保持必填：默认值规则只存在于 `cordis-ext` 一处，市场不复制第二份。
   */
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category?: string;
  readonly publisher?: string;
  readonly version?: string;
  readonly builtIn?: boolean;
}

/** 把宿主自报的分类收敛到市场词表；未知值落到平台类，不静默丢弃条目。 */
export function toPluginCategory(value?: string): PluginCategory {
  return value && value in PLUGIN_CATEGORY_LABELS
    ? (value as PluginCategory)
    : "platform";
}

/** 直接依赖包用这个抽象类作为多绑定 token；构造和发现阶段不执行插件。 */
export abstract class MarketPluginStarter {
  abstract readonly manifest: Omit<PluginMarketManifest, "plugin" | "load">;
  readonly inject: NonNullable<CordisPlugin["inject"]> = [];
  abstract apply(ctx: Context, config: unknown): void | Promise<void>;
}

/** 保留 DI 单例的 this；每次安装的 ctx 和副作用则归该次 Cordis Fiber。 */
export function marketStarterManifest(starter: MarketPluginStarter): PluginMarketManifest {
  return {
    ...starter.manifest,
    load: async () => ({
      name: starter.manifest.id,
      inject: starter.inject,
      apply: (ctx: Context, config: unknown) => starter.apply(ctx, config),
    }),
  };
}

export type PluginLicenseStatus =
  | "unknown"
  | "checking"
  | "active"
  | "missing"
  | "expired"
  | "error";

export type PluginMarketState =
  | "available"
  | "checking"
  | "installing"
  | "installed"
  | "locked"
  | "error";

/** Cordis 4.1 FiberState 的稳定 wire code，避免 UI 直接依赖数字状态。 */
export type PluginRuntimeState =
  | "not-loaded"
  | "pending"
  | "loading"
  | "active"
  | "failed"
  | "unloading"
  | "disposed";

export const PLUGIN_RUNTIME_STATE_LABELS: Readonly<
  Record<PluginRuntimeState, string>
> = {
  "not-loaded": "未加载",
  pending: "等待依赖",
  loading: "加载中",
  active: "运行中",
  failed: "加载失败",
  unloading: "卸载中",
  disposed: "已卸载",
};

export interface PluginMarketRecord {
  readonly manifest: PluginMarketManifest;
  readonly state: PluginMarketState;
  readonly runtimeState: PluginRuntimeState;
  readonly licenseStatus: PluginLicenseStatus;
  readonly entitlement?: PluginEntitlement;
  readonly error?: string;
}

export interface PluginMarketOptions {
  readonly entries?: readonly PluginMarketManifest[];
  readonly autoInstall?: readonly string[];
  readonly entitlementProvider?: PluginEntitlementProvider;
}

export interface PluginEntitlementProvider {
  check(input: PluginEntitlementCheckInput): Promise<PluginEntitlement>;
  openPurchase?(manifest: PluginMarketManifest): void | Promise<void>;
}

export function normalizePluginManifest(
  manifest: PluginMarketManifest,
): PluginMarketManifest {
  return manifest.category ? manifest : { ...manifest, category: "platform" };
}

export function pluginRuntimeStateLabel(state: PluginRuntimeState): string {
  return PLUGIN_RUNTIME_STATE_LABELS[state];
}
