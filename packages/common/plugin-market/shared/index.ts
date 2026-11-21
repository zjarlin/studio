import type { Plugin as CordisPlugin } from "@deepseek-ai/cordis";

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
  readonly plugin?: CordisPlugin;
  /** 授权成功后才执行的动态插件加载器；付费插件不要把实现直接放到首屏入口。 */
  readonly load?: () => Promise<CordisPlugin>;
  readonly pricing?: PluginPricing;
  readonly config?: unknown;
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
