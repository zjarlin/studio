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

/**
 * 内核装配类：**默认隐藏**的分类。
 *
 * 这三个分类下不出现「可安装的东西」——它们描述的是宿主自己的开机接线：
 * `platform` 是 Cordis/Vue/路由/请求端口，`layout` 是顶栏与侧栏扩展点，
 * `developer` 是排查工具。用户既不能卸载也不能授权，把它们摆在默认视图里，
 * 只会把「物联网产品与设备」这类真正需要用户决定的功能挤到几十屏之后。
 *
 * `system` / `business` / `integration` 不算内核：即便是 `builtIn` 的条目
 * （构建期就装进去的业务功能）也默认显示——它们在界面上就是「这个应用有哪些功能」，
 * 用户找不到它们时只会以为功能没装。
 */
export const KERNEL_PLUGIN_CATEGORIES = [
  "platform",
  "layout",
  "developer",
] as const;

/**
 * 该分类是否属于「内核装配项」。
 *
 * 放在 `shared` 而不在面板里：默认显示什么、空态怎么解释、文档怎么描述必须是同一份判定；
 * 三处各写一遍条件，改一处就会让空态开始说谎。
 */
export function isKernelPluginCategory(
  category: PluginCategory | undefined,
): boolean {
  return (
    category !== undefined &&
    (KERNEL_PLUGIN_CATEGORIES as readonly string[]).includes(category)
  );
}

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
   * 构建期就存在，但**默认开着、用户可关**的功能条目。
   *
   * `builtIn` 回答的是「能不能卸」：宿主开机接线（Vue、路由、端口绑定）卸掉就是坏状态，
   * 所以它是内置的、市场不给装卸按钮。但业务功能是另一回事 —— 它本来就该能被关掉，
   * 只是「刚装好这个应用时不想让人先去点一下安装」。两者混在一个字段里，结果只有
   * 「永远开着」和「永远关着」，热插拔就无从谈起。
   *
   * 所以：`defaultEnabled: true` + `builtIn: false` = 启动时自动安装，市场里可装卸。
   * 别用它给内核插件开后门（那会把「卸掉就白屏」的条目变成可卸的）。
   */
  readonly defaultEnabled?: boolean;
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
