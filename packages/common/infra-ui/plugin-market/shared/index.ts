import type { Context, Plugin } from "@deepseek-ai/cordis";
import type { EntryChange } from "@zjarlin/plugin-loader/shared";
export type { Context as PluginContext } from "@deepseek-ai/cordis";
export type { EntryChange } from "@zjarlin/plugin-loader/shared";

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
  /** 自动安装的插件 ID，不是 Cordis 服务名。 */
  readonly requires?: readonly string[];
  /** 仅声明互操作关系，不触发安装或阻止卸载。 */
  readonly optional?: readonly string[];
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
   * 这个条目**拥有的页面组件名**（`v-meta` 采集出来的 `component`，例如 `iot/assets/index`）。
   *
   * 为什么需要它：页面由宿主构建期目录（`virtual:page-catalog`）统一注册进路由，
   * 而市场条目是**运行期**的开关。两者之间没有天然联系 —— 于是出现过两个真实症状：
   *
   *   1. 卸掉「产品与设备」之后，卡片变回「安装」，但侧栏的「产品与设备」还在、
   *      点进去照样能开（页面与它的服务是两份注册，市场只关了后者）；
   *   2. 更糟的一种：菜单还在，页面却因为 `inject` 的服务被解绑而白屏。
   *
   * 所以页面归属必须写在条目自己的清单里：市场按它维护一张「页面 → 条目」的归属表，
   * 再把「归属条目当前不是 `installed`」的那些页面投影成隐藏集合
   * （`PluginMarket.hiddenPageComponents()`，经 `HOST_PLUGIN_MENUS` 端口给宿主菜单）。
   * 路由与侧栏读的是同一个集合，所以卸载是「侧栏少一行 **且** 直链 404」。
   *
   * 三条约定：
   *   * 省略 = 「这个条目没有页面」（纯服务、纯设置页签、纯驾驶舱呈现器）；
   *   * 值必须与页面 `v-meta` 采集出的 `component` **逐字相同**（`iot/assets/index`），
   *     不要另建映射表 —— 菜单过滤、路由装配、漂移告警三处用的是同一个字段；
   *   * 只给 `defaultEnabled`（可卸）的条目写。`builtIn` / `hostManaged` 的页面归宿主
   *     生命周期，市场永远不会隐藏它们，写了也只是文档。
   *
   * 不要为了「市场卡片好看」乱填：填错的代价是**别的包的页面**跟着这个开关一起消失。
   */
  readonly pages?: readonly string[];
  /**
   * 由宿主编译期生命周期管理：条目只是 `getAll(CompiletimePlugin)` 的投影，
   * 不是市场 Fiber，安装/卸载/授权都无意义。
   */
  readonly hostManaged?: boolean;
  /**
   * 依赖门：这些 Cordis 服务不在时，条目停在 `pending`，**连 `load()` 都不跑**。
   *
   * 为什么要单独一个字段，而不是靠插件自己的 `inject`：插件对象（或 Starter 的
   * `apply`）上的 `inject` 是**内层** Fiber 的等待条件 —— 依赖消失时内层变 PENDING，
   * 而外层（装载动作）不知道发生过什么，于是依赖回来时**不会**重新执行 `load()`。
   * 实测症状：远端 chunk 只在第一次拉到过，重启出来的那一代沿用上一代的实现对象
   * （探针里 `loads` 停在 1、`apply` 跑了两次）。
   *
   * 写在这里的是「值不值得为它跑一次 `load()`」的判据。`MarketPluginStarter` 的
   * `inject` 会自动填进来（见 {@link marketStarterManifest}），业务作者不用写两遍。
   */
  readonly inject?: readonly string[];
  readonly plugin?: Plugin;
  /** 授权成功后才执行的动态插件加载器；付费插件不要把实现直接放到首屏入口。 */
  readonly load?: () => Promise<Plugin>;
  readonly pricing?: PluginPricing;
  readonly config?: unknown;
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
  readonly inject: NonNullable<Plugin["inject"]> = [];
  abstract apply(ctx: Context, config: unknown): void | Promise<void>;
}

/** 把 Cordis 的数组/对象两种 inject 形状统一成市场清单的名字数组。 */
function injectNamesOf(inject: NonNullable<Plugin["inject"]>): readonly string[] {
  return Array.isArray(inject) ? inject : Object.keys(inject)
}

/** 保留 DI 单例的 this；每次安装的 ctx 和副作用则归该次 Cordis Fiber。 */
export function marketStarterManifest(starter: MarketPluginStarter): PluginMarketManifest {
  return {
    ...starter.manifest,
    // 两处都要：`inject` 是**装载动作**的依赖门（依赖不满足时连 `load()` 都不跑，
    // 依赖恢复后才重新跑一遍），插件对象上的那份是内层 Fiber 的等待条件。
    // 只写后者时，依赖消失再回来不会重建装载动作，`load()` 一辈子只执行一次。
    //
    // **合并而不是覆盖**：`manifest` 的形状是 `Omit<PluginMarketManifest, "plugin"|"load">`，
    // 里面本来就有 `inject`，所以 `readonly manifest = { ..., inject: ['a'] }` 是合法的。
    // 写成 `inject: starter.inject` 会让实例上那个（默认 `[]`）把它盖掉 ——
    // 类型不报错、运行时装载动作永远不等依赖，症状是「插件起来就 500，报某个服务
    // 不存在」，而依赖声明在代码里明明写着。实测：`{ inject: ['svc:a'] }` +
    // `override inject = ['svc:b']` → 得到 `['svc:b']`。
    inject: [...new Set([
      ...(starter.manifest.inject ?? []),
      ...injectNamesOf(starter.inject),
    ])],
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

/**
 * 卡片右侧那个按钮此刻该画哪一种。
 *
 * 动作是**互斥的四选一**，不是一个布尔开关：`locked`（内置，真禁用）/
 * `busy`（正在装或正在查授权）/ `uninstall`（已装且可卸）/ `install`（可装）。
 * `installed` 与 `available` 之间来回切换的那一层「同一个按钮换文案」曾经让用户
 * 看不出点下去会发生什么 —— 尤其「已安装」三个字既不说明能点，也不说明会卸载。
 */
export type PluginCardAction = "locked" | "busy" | "uninstall" | "install";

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

/** 持久化条目的一行读回形状。数据库方言和表结构不泄漏到市场。 */
export interface PluginRegistryEntry {
  readonly id: string;
  readonly name: string;
  readonly config?: unknown;
  readonly enabled: boolean;
  readonly sort: number;
}

/** 市场可选的持久化端口；未绑定时市场退回进程内状态。 */
export interface ExternalRelease {
  id: string;
  name: string;
  description: string;
  version: string;
  active: boolean;
  installed: boolean;
  frontend: boolean;
  sha256?: string;
  /** 远端制品清单里的必需依赖；前端图谱与安装排序共用同一组字段。 */
  requires?: readonly string[];
  /** 远端制品清单里的可选协作方；不自动安装，也不阻止卸载。 */
  optional?: readonly string[];
  error?: string;
}

export abstract class PluginRegistryPort {
  catalog?(): Promise<ExternalRelease[]>;
  change?(id: string, action: 'install' | 'uninstall' | 'disable'): Promise<void>;
  frontend?(id: string, sha256: string): Promise<Plugin>;
  abstract list(): Promise<readonly PluginRegistryEntry[]>;
  abstract apply(change: EntryChange): Promise<void>;
}

/**
 * 「现在能不能读写注册表」。
 *
 * 注册表落在需要登录的后台接口上（`/system/runtime-plugin` 只允许超管），
 * 而市场的装配发生在**登录之前**：登录页本身也是由可装卸插件渲染的。
 * 没有这道门时，启动阶段会先打一次 GET、再对每个装上的插件打一次 PUT，
 * 在登录页堆出十几条 `未登录或令牌已失效` —— 而在登录页上报「失效」是错的：
 * 那时本来就没有会话。
 *
 * 为什么是一个可注入的门，而不是在市场里直接读会话：市场是平台包，
 * 不认识 `system-auth`（那会让 `plugin-market → system-auth` 成为一条新的包边）。
 * 「有没有会话」由宿主适配层回答，市场只问「现在能不能写」。
 *
 * 省略门 = 总是可写。单测、独立预览、服务端渲染这类没有会话概念的运行形态
 * 因此保持原行为，不需要各自伪造一份「已登录」。
 */
export interface PluginRegistryGate {
  /** 当前是否允许读写注册表（登录后 / 演示模式）。 */
  active(): boolean;
  /** 会话或数据模式变化时通知；返回取消订阅函数。 */
  subscribe?(listener: () => void): () => void;
}

export interface PluginMarketOptions {
  readonly entries?: readonly PluginMarketManifest[];
  readonly autoInstall?: readonly string[];
  readonly entitlementProvider?: PluginEntitlementProvider;
  readonly registry?: PluginRegistryPort;
  readonly registryGate?: PluginRegistryGate;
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

export { HOST_CORDIS_PLUGINS } from "./host-plugins.ts";
export { compareStable, installationOrder } from './dependencies.ts';
export {
  buildPluginDependencyGraph,
  type PluginDependencyDiagnosticCode,
  type PluginDependencyGraph,
  type PluginDependencyGraphDiagnostic,
  type PluginDependencyGraphEdge,
  type PluginDependencyGraphInput,
  type PluginDependencyGraphNode,
  type PluginDependencyGraphOptions,
  type PluginDependencyKind,
} from './graph.ts';
