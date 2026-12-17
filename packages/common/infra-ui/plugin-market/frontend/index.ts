import { shallowRef } from "vue";
import { installationOrder, latestReleases } from "../shared/dependencies.ts";
import {
  Context,
  Service,
  type Fiber,
  type Plugin,
} from "@deepseek-ai/cordis";
import type { ResolvedCompiletimePluginManifest } from "@zjarlin/cordis-ext/frontend";
import {
  createPluginEntry,
  type PluginEntry,
  type PluginEntryPhase,
} from "@zjarlin/plugin-loader";
import type { EntryChange, EntryShape } from "@zjarlin/plugin-loader/shared";
// 菜单层与市场的交接点：市场登记「哪些页面归哪个条目」，ui-kit 只读结果。
// 方向必须是单向的（市场 → 服务 → ui-kit），反向 import 会成一条包级环。
import { HOST_PLUGIN_MENUS } from "@zjarlin/navigation/shared/plugin-menus";
import { MENUS_CHANGED_EVENT } from "@zjarlin/navigation/events";
import { createConsoleLogger } from "@zjarlin/platform-logger/console";

import {
  normalizePluginManifest,
  type PluginRegistryEntry,
  type ExternalRelease,
  type PluginRegistryGate,
  type PluginRegistryPort,
  type PluginEntitlement,
  type PluginEntitlementCheckInput,
  type PluginEntitlementProvider,
  type PluginLicenseStatus,
  type PluginMarketManifest,
  type PluginMarketOptions,
  type PluginMarketRecord,
  type PluginMarketState,
  type PluginRuntimeState,
  toPluginCategory,
} from "../shared/index.ts";

/**
 * 市场的日志出口。
 *
 * 四条输出都是「装配错误 / 注册表不可用」—— 它们不该被当成正常流程吞掉，也不该
 * 在客户现场刷 `info`：档位 `warn`，前缀统一 `plugin-market`（原先是手写在每条消息
 * 里的字面量，前缀挪到这里之后消息本身只描述事件）。
 */
const logger = createConsoleLogger({ level: "warn", prefix: "plugin-market" });

export * from "../shared/index.ts";

/**
 * 条目的 `phase` 直接就是市场的 `runtimeState`。
 *
 * 不写一个换算函数：两边是**逐字相同**的七个字符串（`pending` / `loading` /
 * `active` / `failed` / `unloading` / `disposed`），`not-loaded` 只由
 * `register()` 自己写（「清单登记了、从来没装过」，条目还不存在）。
 * 加一层恒等映射只会让读代码的人以为两者有差异，进而去两边对字段。
 *
 * 代价是这份一致性没有被类型系统钉住：`createPluginEntry` 的 `PluginEntryPhase`
 * 若改名，这里会编译报错（`PluginRuntimeState` 不收那个字符串），所以不是静默的。
 */
const runtimeStateOf = (phase: PluginEntryPhase): PluginRuntimeState => phase;

declare module "@deepseek-ai/cordis/lib/types/context" {
  interface Context {
    "plugin-market": PluginMarket;
    pluginMarket: PluginMarket;
  }
}

const CORDIS_FIBER_STATE: Record<number, PluginRuntimeState> = {
  0: "pending",
  1: "loading",
  2: "active",
  3: "failed",
  4: "disposed",
  5: "unloading",
};

const MARKET_REGISTRATION = Symbol.for("zjarlin.plugin-market.registration");

interface MarketRegistrationMetadata {
  readonly id: string;
  readonly manifest?: PluginMarketManifest;
  readonly resolve?: (ctx: Context) => PluginMarketManifest;
}

function pluginRuntimeStateOf(fiber: Fiber): PluginRuntimeState {
  return fiber.uid === null
    ? "disposed"
    : CORDIS_FIBER_STATE[fiber.state] ?? "pending";
}

/**
 * 把一份插件清单变成 Cordis 插件；插件被装载时会自行向市场注册清单。
 *
 * 清单的 owner 是当前 Fiber，因此插件卸载时会连同市场记录一起回收。
 * 宿主只需要发现并装载这些注册插件，不再维护一个集中式清单数组。
 */
export function createPluginMarketRegistration(
  manifest: PluginMarketManifest,
): Plugin {
  const normalizedManifest = normalizePluginManifest(manifest);
  const apply = (ctx: Context): void => {
    ctx.get("plugin-market")!.register(normalizedManifest, ctx);
  };
  Object.defineProperty(apply, MARKET_REGISTRATION, {
    value: {
      id: normalizedManifest.id,
      manifest: normalizedManifest,
    } satisfies MarketRegistrationMetadata,
  });
  return {
    name: `plugin-market/register/${normalizedManifest.id}`,
    inject: ["plugin-market"],
    apply,
  };
}

/** 创建声明宿主依赖、并在插件装载时生成市场清单的自注册入口。 */
export function createInjectedPluginMarketRegistration(options: {
  readonly id: string;
  readonly inject: readonly string[];
  readonly manifest: (ctx: Context) => PluginMarketManifest;
}): Plugin {
  const apply = (ctx: Context): void => {
    const manifest = normalizePluginManifest(options.manifest(ctx));
    if (manifest.id !== options.id) {
      throw new Error(`插件清单 ID 不匹配：${options.id}`);
    }
    ctx.get("plugin-market")!.register(manifest, ctx);
  };
  Object.defineProperty(apply, MARKET_REGISTRATION, {
    value: {
      id: options.id,
      resolve: options.manifest,
    } satisfies MarketRegistrationMetadata,
  });
  return {
    name: `plugin-market/register/${options.id}`,
    inject: ["plugin-market", ...options.inject],
    apply,
  };
}

/** Cordis 插件市场服务；插件实例由当前市场 Fiber 托管。 */
export class PluginMarket extends Service {
  static provide = "plugin-market";

  readonly records = shallowRef<readonly PluginMarketRecord[]>([]);
  /**
   * 「页面组件名 → 拥有它的条目 id」。
   *
   * 由各条目清单的 `pages` 投影而来，**与安装状态无关**：它是归属表，不是开关表。
   * 开关由 {@link hiddenPageComponents} 算。
   */
  private readonly pageOwners = new Map<string, string>();
  /**
   * 上一次广播给宿主的「隐藏页面」签名。
   *
   * 只在**真的变了**的时候发一次刷新：`refresh()` 会被安装、重试、排序、授权检查
   * 等一堆路径调用（启动期 `installBuiltIns()` 一个人就走十几次），每次都广播
   * 会让菜单在首屏重装十几遍 —— 症状是「登录后侧栏闪个不停」。
   */
  private lastPageVisibility = "";
  /**
   * `installBuiltIns()` 是否已经跑完一轮。
   *
   * 它之前的所有 `refresh()` 都是「按代码清单把应用装起来」的中间态：注册顺序决定
   * 条目一条条出现，签名会从「全隐藏」一路变成「全部可见」。这些中间态既不该广播
   * （用户还没看到界面），也不该被当成基线 —— 基线取装完之后的那一份，之后就只剩
   * 用户自己的装卸在改它。
   */
  private bootstrapped = false;
  private readonly manifests = new Map<string, PluginMarketManifest>();
  private readonly registrationOrder: string[] = [];
  private readonly entries = new Map<string, PluginEntry>();
  /**
   * 正在经历**首次安装**的条目。
   *
   * 只在集合里时，条目状态变化不会把记录推到 `installed`：`createPluginEntry` 会同步
   * 回调一次（outer 刚建出来，`phase` 还是 `loading`），此时卡片应当继续显示「安装中」，
   * 否则用户看到「已安装」比真装完早了一个远端 chunk 的时间。
   */
  private readonly installing = new Set<string>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly waiting = new Map<string, string>();
  private readonly external = new Map<string, ExternalRelease>();
  private catalogTask = Promise.resolve();
  private readonly entitlementChecks = new Map<string, Promise<boolean>>();
  private readonly persistedFibers = new Map<string, Fiber>();
  private readonly entitlementProvider: PluginEntitlementProvider | undefined;
  private readonly registry: PluginRegistryPort | undefined;
  /**
   * 注册表读写闸门（登录后 / 演示模式才 true）。
   *
   * 见 `PluginRegistryGate` 的说明：市场的装配发生在登录之前，那时既读不出也写不进
   * `runtime_plugin`（只允许超管），硬打只会得到一串 401。
   */
  private readonly registryGate: PluginRegistryGate | undefined;
  /** 闸门关闭期间挂起的持久化动作；闸门打开后按原始顺序重放。 */
  private readonly pendingPersist = new Map<string, EntryChange>();
  /**
   * 「这段流程不要写库」的嵌套深度（`installBuiltIns()` 与 `restorePersisted()`
   * 共用一层，所以是计数器而不是布尔）。
   *
   * 这两段里的安装**都不是用户动作**：
   * - `installBuiltIns()` 每次启动都按代码里的清单重来一遍；
   * - `restorePersisted()` 是**读回**这条单向路，它装出来的条目正是库里的那一行。
   *
   * 让它们写库有两个真实后果。第一，登录瞬间闸门刚打开，库里真正的值还没读回来
   * （重放排在 `restorePersisted()` 之前），写进去的是构建期默认 `config`，等于把
   * 用户改过的配置清空；第二，读回时 `install()` 会按**注册顺序**重算 `sort`，
   * 把用户在面板里排过的顺序顶掉 —— 症状是「每次刷新顺序又变回默认」。
   *
   * 所以：读与启动一律不写；只有真正的用户装卸、改配置才落库。
   */
  private quietDepth = 0;

  private readonly disabledPersisted = new Set<string>();
  private readonly registrationRuntimes = new WeakMap<object, string>();
  private readonly registrationOwners = new Map<string, Fiber>();
  private readonly placeholders = new Set<string>();
  /** 在「不写库」的模式里跑一段流程；异常照常往外抛。 */
  private async quietly<T>(task: () => Promise<T>): Promise<T> {
    this.quietDepth += 1;
    try {
      return await task();
    } finally {
      this.quietDepth -= 1;
    }
  }

  constructor(ctx: Context, config: PluginMarketOptions = {}) {
    super(ctx, PluginMarket.provide);
    this.entitlementProvider = config.entitlementProvider;
    this.registry = config.registry;
    this.registryGate = config.registryGate;
    if (this.registry?.catalog) {
      ctx.effect(() => {
        const sync = () => this.syncCatalog().catch(error => logger.warn('外部插件同步失败', { error }));
        const unsubscribe = this.registryGate?.subscribe?.(sync);
        const timer = setInterval(sync, 30000);
        void sync();
        return () => {
          clearInterval(timer);
          unsubscribe?.();
        };
      }, 'plugin-market.external');
    }
    ctx.effect(() => {
      // 「登录前攒下的东西」在登录那一刻补上。
      //
      // 闸门第一次打开时做两件事，顺序不能反：
      //   1. 补写本次启动已经产生的变更（登录前装上/卸掉的条目）；
      //   2. 读回库里的状态并恢复。
      // 反过来的话，第 2 步读到的旧行会盖掉第 1 步刚写的 `enabled`。
      //
      // effect 体**必须返回 disposer**（`ctx.effect` 的签名是
      // `() => SyncEffect`，返回 void 是类型错误，也是真的泄漏：闸门订阅不会
      // 随 fiber 卸载退订）。这里直接把订阅的取消函数当作 effect 的 disposer，
      // 不再嵌套第二个 `ctx.effect(() => unsubscribe)`。
      let wasOpen = this.registryAllowed();
      const unsubscribe = this.registryGate?.subscribe?.(() => {
        const open = this.registryAllowed();
        if (open && !wasOpen) void this.flushPending().catch(() => undefined);
        wasOpen = open;
      });
      // 装配时闸门已经开着（演示模式，或宿主在装配前就恢复了会话）：直接补一次，
      // 不依赖订阅者的第一次回调 —— 有些闸门只在真的变化时才通知。
      if (wasOpen) void this.flushPending().catch(() => undefined);
      return () => unsubscribe?.();
    }, "plugin-market.registry-gate");
    ctx.effect(() => {
      const disposePlugin = ctx.on("internal/plugin", (fiber: Fiber) => {
        this.observeRegistrationFiber(fiber);
        this.observeRuntimeState(fiber);
      });
      const disposeStatus = ctx.on("internal/status", (fiber: Fiber) => {
        this.observeRegistrationFiber(fiber);
        this.observeRuntimeState(fiber);
      });
      return () => {
        disposePlugin();
        disposeStatus();
      };
    }, "plugin-market.observe-fibers");
    for (const entry of latestReleases(config.entries ?? [])) {
      this.register(entry);
    }
  }

  /**
   * 「现在不该出现在侧栏/路由里的页面组件名」。
   *
   * 判据只有一条：这个页面**归属于某个可装卸条目**，而该条目当前不是 `installed`。
   * 这里刻意不做「内置条目失败就不显示页面」：`builtIn` 是开机接线（首页、个人中心、
   * 组态画布），它们一旦加载失败就把侧栏清空，等于把一个局部故障放大成整站不可用。
   * 所以内置与宿主管理的条目**永远不产生隐藏项**，只有用户真的能卸掉的功能才算。
   *
   * **启动装载结束前返回空集**：那段时间条目正一条条从「未注册」变成「已安装」，
   * 按「没装」算会把首屏本该有的页面一起藏掉。宿主壳的第一版菜单正是在这个窗口里
   * 装配的（`final` 阶段的挂载插件先跑，`installBuiltIns()` 是同阶段的下一个插件），
   * 命中过两个真实后果：首页 `pages` 也归某个 `defaultEnabled` 条目时 `homePage` 为
   * 空、被入口门送去个人中心；深链接进 `/iot/device` 时守卫判不可达、被弹回根路径。
   * 真正的用户卸载都发生在启动之后，所以这段放行不会把「已卸载的页面」永久漏出来 ——
   * 装载落定后 {@link installBuiltIns} 会补一次广播，把最终的集合交给宿主重装配。
   *
   * 返回新集合而不是缓存的 Set：调用方（宿主菜单装配）会把它整个交给
   * `planMenuRoutes`，缓存一个可变集合反而让「什么时候刷新」变成隐式契约。
   */
  hiddenPageComponents(): ReadonlySet<string> {
    const hidden = new Set<string>();
    if (!this.bootstrapped) return hidden;
    if (this.pageOwners.size === 0) return hidden;
    // 先在一条循环里算出「装了的是哪些 id」，不要把 `records` 的线性查找放进
    // 归属表循环里：两个集合都只有几十项，但嵌套查找会让「谁慢」变成下一次加页面时的谜。
    const installed = new Set<string>();
    for (const record of this.records.value) {
      if (record.state === "installed") installed.add(record.manifest.id);
    }
    for (const [component, ownerId] of this.pageOwners) {
      const manifest = this.manifests.get(ownerId);
      if (!manifest) continue;
      // 内置 / 宿主管理的条目不可卸载，页面归宿主生命周期：永远显示。
      if (manifest.builtIn || manifest.hostManaged) continue;
      if (!installed.has(ownerId)) hidden.add(component);
    }
    return hidden;
  }

  /**
   * 按当前**全部**清单重建页面归属表。
   *
   * 重建而不是「只改刚注册那一条」：归属表的输入是「注册了哪些条目、各自声明了哪些页面」，
   * 那是个随时可能因为一次 `unregister()` 而整体变化的集合。增量维护在这里会漏一种情况 ——
   * A 与 B 声明同一页时 A 先到（B 被拒），A 注销后那一页就谁都不归了，于是 B 明明没装、
   * 页面却照常显示。条目只有几十条，整表重建的代价可以忽略，换来的是「表 == 清单」这条
   * 不需要证明的不变量。
   */
  private rebuildPageOwners(): void {
    this.pageOwners.clear();
    for (const manifest of this.manifests.values()) {
      for (const component of manifest.pages ?? []) {
        const previous = this.pageOwners.get(component);
        if (previous !== undefined) {
          // 两个条目声明同一个页面是装配错误：静默让后者覆盖会让「卸载 A 却把 B 的页面
          // 藏起来」这类症状在下一次改动时冒出来，而那时没人记得这里有一条隐式覆盖。
          // 以注册顺序先到者为准 —— 后到的那个只会看到一条 warn，不会改归属。
          if (previous !== manifest.id) {
            logger.warn("页面同时归属多个条目，以先声明者为准", {
              component,
              first: previous,
              second: manifest.id,
            });
          }
          continue;
        }
        this.pageOwners.set(component, manifest.id);
      }
    }
  }

  register(manifest: PluginMarketManifest, owner: Context = this.ctx): void {
    const normalizedManifest = normalizePluginManifest(manifest);
    const existing = this.manifests.get(normalizedManifest.id);
    if (normalizedManifest.version !== undefined) {
      const candidates = existing?.version ? [existing, normalizedManifest] : [normalizedManifest];
      const latest = latestReleases(candidates).next().value;
      if (!latest || (latest === existing && existing?.version !== normalizedManifest.version)) {
        return;
      }
    }
    if (existing) {
      const wasPlaceholder = this.placeholders.has(normalizedManifest.id);
      const sameRegistration =
        this.registrationOwners.get(normalizedManifest.id) === owner.fiber;
      // 宿主投影（`registerHost()` 建的 `hostManaged` 记录）不是一次**注册**，只是一条
      // 「这个内核插件叫什么」的预告：它没有自己的 Fiber，也没有安装动作。内核插件里
      // 有一部分（`host/page-components` 这类）本来就会用 `createPluginMarketRegistration()`
      // 注册自己的条目，那时它才是真的装了。把预告当成「别人占了同一个 id」直接抛错，
      // 等于禁止内核插件自注册 —— 症状是整个应用启动即挂（`register()` 抛在 `apply()` 里，
      // 组合根没有捕获，`#app` 永远空着）。
      const wasHostProjection = existing.hostManaged === true;
      if (
        !this.placeholders.has(normalizedManifest.id) &&
        !wasHostProjection &&
        !sameRegistration &&
        existing !== normalizedManifest
      ) {
        throw new Error(`插件重复注册：${normalizedManifest.id}`);
      }
      this.manifests.set(normalizedManifest.id, normalizedManifest);
      this.rebuildPageOwners();
      this.placeholders.delete(normalizedManifest.id);
      this.refresh(normalizedManifest.id, {
        runtimeState: this.registrationState(normalizedManifest.id),
      });
      this.bindRegistrationOwner(normalizedManifest.id, owner);
      this.resumeWaiting(normalizedManifest.id);
      if (
        wasPlaceholder &&
        (normalizedManifest.builtIn || normalizedManifest.defaultEnabled) &&
        !normalizedManifest.hostManaged &&
        (normalizedManifest.plugin || normalizedManifest.load)
      ) {
        void this.install(normalizedManifest.id).catch(() => undefined);
      }
      return;
    }
    this.manifests.set(normalizedManifest.id, normalizedManifest);
    this.rebuildPageOwners();
    this.registrationOrder.push(normalizedManifest.id);
    this.refresh(normalizedManifest.id, {
      state: "available",
      runtimeState: "not-loaded",
    });
    this.bindRegistrationOwner(normalizedManifest.id, owner);
    this.resumeWaiting(normalizedManifest.id);
  }

  /**
   * 登记一个由宿主编译期生命周期管理的插件。
   *
   * 清单来自插件对象自身的 `manifest`（`getAll(CompiletimePlugin)` 的投影），
   * 这里不创建可装卸的 Fiber：它已经在宿主启动阶段应用过了。
   *
   * 幂等：宿主插件是「派生清单」而不是「某次 Fiber 打开时抢注的条目」，宿主重启
   * 组合根（或 HMR 重跑 `apply`）会把同一批 `manifest` 再投影一次。这里显式覆盖
   * 上一次的投影，而不是交给 `register()` 抛「插件重复注册」——后者是给真有两个
   * Fiber 抢同一个 id 的错误场景准备的。
   */
  registerHost(manifest: ResolvedCompiletimePluginManifest): void {
    const normalized = normalizePluginManifest({
      ...manifest,
      category: toPluginCategory(manifest.category),
      builtIn: true,
      hostManaged: true,
    });
    if (this.manifests.has(normalized.id)) {
      this.manifests.set(normalized.id, normalized);
      this.rebuildPageOwners();
      this.refresh(normalized.id, {
        state: "installed",
        runtimeState: "active",
        licenseStatus: "active",
        error: undefined,
      });
      return;
    }
    this.register(normalized);
    this.refresh(normalized.id, {
      state: "installed",
      runtimeState: "active",
      licenseStatus: "active",
    });
  }

  private bindRegistrationOwner(id: string, owner: Context): void {
    if (owner === this.ctx || this.registrationOwners.has(id)) return;
    this.registrationOwners.set(id, owner.fiber);
    owner.effect(
      () => async () => {
        await this.disposeEntry(id);
        this.unregister(id);
      },
      `plugin-market.register(${id})`,
    );
  }

  private observeRegistrationFiber(fiber: Fiber): void {
    const runtime = fiber.runtime;
    if (!runtime) return;
    const metadata = (
      runtime.callback as Function & {
        [MARKET_REGISTRATION]?: MarketRegistrationMetadata;
      }
    )[MARKET_REGISTRATION];
    if (!metadata) return;
    this.registrationRuntimes.set(runtime, metadata.id);
    if (fiber.uid === null) return;

    let manifest = metadata.manifest;
    if (!manifest && metadata.resolve) {
      try {
        manifest = normalizePluginManifest(metadata.resolve(fiber.ctx));
      } catch {
        manifest = {
          id: metadata.id,
          name: metadata.id,
          description: "等待依赖注入完成后加载。",
          category: "platform",
          publisher: "Cordis",
          builtIn: true,
        };
        this.placeholders.add(metadata.id);
      }
    }
    if (!manifest) return;
    this.register(manifest, fiber.ctx);
    if (this.entries.has(metadata.id)) return;
    const registrationState = pluginRuntimeStateOf(fiber);
    this.refresh(metadata.id, {
      runtimeState:
        registrationState === "pending" || registrationState === "failed"
          ? registrationState
          : registrationState === "disposed" ||
              registrationState === "unloading"
            ? registrationState
            : "not-loaded",
    });
  }

  /**
   * 只盯**注册**插件自己的 Fiber。
   *
   * 被市场装出来的插件不在路由表里：它的状态由 `createPluginEntry` 的 `onChange`
   * 直接送过来（那条通道还负责依赖消失后的 `pending`、装载失败后的 `failed`）。
   * 两处都写一遍，会让「谁最后写谁生效」变成一场竞态。
   */
  private observeRuntimeState(fiber: Fiber): void {
    const runtime = fiber.runtime;
    if (!runtime) return;
    const registrationId = this.registrationRuntimes.get(runtime);
    if (!registrationId) return;
    const registrationState = pluginRuntimeStateOf(fiber);
    if (
      registrationState === "pending" ||
      registrationState === "failed" ||
      registrationState === "disposed"
    ) {
      this.refresh(registrationId, { runtimeState: registrationState });
    }
  }

  private registrationState(id: string): PluginRuntimeState {
    const record = this.records.value.find((entry) => entry.manifest.id === id);
    return record?.runtimeState ?? "not-loaded";
  }

  unregister(id: string): void {
    if (this.entries.has(id))
      throw new Error(`插件仍在运行，不能移除清单：${id}`);
    this.waiting.delete(id);
    this.manifests.delete(id);
    this.rebuildPageOwners();
    this.registrationOwners.delete(id);
    this.placeholders.delete(id);
    this.entitlementChecks.delete(id);
    const index = this.registrationOrder.indexOf(id);
    if (index >= 0) this.registrationOrder.splice(index, 1);
    this.records.value = this.records.value.filter(
      (record) => record.manifest.id !== id,
    );
    // 这一条自己不会再出现在菜单里了（清单都没了），但**它声明的页面**可能刚被
    // 这里的 `rebuildPageOwners()` 让给了别的条目，也可能是最后一条声明者。
    // 两种情况都改了隐藏集合，所以照样要走一次广播。
    this.syncPageVisibility();
  }

  /**
   * 按注册顺序安装「启动即启用」的插件；依赖顺序由发现器的目录顺序决定。
   *
   * 两类都算启动即启用，差别只在用户能不能关掉它：
   *   * `builtIn`：宿主开机接线（Vue、路由、端口绑定）。卸掉就是白屏，市场不给按钮。
   *   * `defaultEnabled`：构建期就带上的**业务功能**。刚装好这个应用时不该让用户先去
   *     点一次安装，但它是功能、不是接线，所以市场里必须能关掉 —— 这就是热插拔。
   *
   * `hostManaged` 的条目已经由宿主启动流程应用过，这里只负责真正需要装 Fiber 的项。
   */
  async installBuiltIns(): Promise<void> {
    // 这一段里的安装全部是「按代码清单把应用装起来」，不是用户的选择，
    // 因此不往注册表里写（见 `quietDepth` 的说明）。
    await this.quietly(async () => {
      await this.restorePersisted();
      for (const id of [...this.registrationOrder]) {
        const manifest = this.manifests.get(id);
        if (!manifest || manifest.hostManaged) continue;
        if (manifest.builtIn || (manifest.defaultEnabled && !this.disabledPersisted.has(id))) {
          await this.install(id);
        }
      }
    });
    // 启动装载跑完，从这一刻起才允许广播（见 `syncPageVisibility`）。
    this.bootstrapped = true;
    this.lastPageVisibility = this.pageVisibilitySignature();
    // 为什么这里还要补一次广播：宿主壳在 `final` 的**挂载**阶段就会装配第一版菜单，
    // 而条目登记与 `installBuiltIns()` 排在它之后 —— 那次装配读到的隐藏集合必然是空的
    // （归属表还没建起来）。于是「用户上次关掉了一个带页面的插件」这一条会在这张
    // 早期菜单里丢掉：侧栏仍然有「产品与设备」，点进去白屏。
    //
    // 判据是「最终签名非空」：空签名说明没有页面该被藏起来，宿主那张空集合的菜单
    // 正好就是对的，补发只会白跑一次 `loadProfile(force)`。非空则一定与它不同
    // （挂载时归属表为空），补发是唯一能让两者对齐的时机 —— 用户此时还没做任何操作。
    if (this.lastPageVisibility !== "" && typeof window !== "undefined") {
      window.dispatchEvent(new Event(MENUS_CHANGED_EVENT));
    }
  }

  /**
   * 兜底：用户真的动了装卸，就把「隐藏投影」打开。
   *
   * `installBuiltIns()` 是启动装载的正式收尾，但不是所有宿主都会走它（单测、独立预览、
   * 别的组合根）。没有这一句时 {@link hiddenPageComponents} 会永远返回空集 ——
   * 症状是「卸载了，菜单还在」，而那正是这条链路要消灭的东西。
   * 只在**用户动作**里判：启动期那批安装包在 `quietly()` 里，不该被当成收尾信号。
   */
  private ensurePageProjectionLive(): void {
    if (this.bootstrapped || this.quietDepth > 0) return;
    this.bootstrapped = true;
    this.lastPageVisibility = this.pageVisibilitySignature();
  }

  private syncCatalog(command?: { id: string; action: 'install' | 'uninstall' }) {
    this.catalogTask = this.catalogTask.then(async () => {
      const registry = this.registry;
      if (!registry?.catalog) return;
      if (command && this.registryAllowed()) {
        await registry.change?.(command.id, command.action);
      }
      const rows = this.registryAllowed() ? await registry.catalog() : [];
      const current = new Set(rows.map(row => row.id));
      for (const id of this.external.keys()) {
        if (!current.has(id)) {
          await this.disposeEntry(id);
          this.external.delete(id);
          this.unregister(id);
        }
      }
      for (const row of rows) {
        await this.syncRelease(row);
      }
    }).catch(error => {
      if (command) {
        this.refresh(command.id, { error: String(error) });
      }
      logger.warn('同步外部插件失败', { error });
    });
    return this.catalogTask;
  }

  private async syncRelease(row: ExternalRelease) {
    const { id, name, version, description, active, sha256 } = row;
    const previous = this.external.get(id);
    if (!previous && this.manifests.has(id)) {
      logger.warn('外部插件与本地注册冲突', { id });
      return;
    }
    if (previous && previous.sha256 === sha256 && previous.active === active && previous.version === version
      && (!active || !row.frontend || this.entries.get(id)?.phase === 'active')) {
      this.external.set(id, row);
      if (previous.error !== row.error) {
        this.refresh(id, { error: row.error });
      }
      return;
    }
    this.external.set(id, row);
    await this.disposeEntry(id);
    const manifest: PluginMarketManifest = {
      id,
      name,
      version,
      description,
      category: 'business',
      ...(row.requires === undefined ? {} : { requires: row.requires }),
      ...(row.optional === undefined ? {} : { optional: row.optional }),
    };
    if (previous) {
      this.manifests.set(id, manifest);
    } else {
      this.register(manifest);
    }
    if (!active || !row.frontend || !sha256) {
      this.refresh(id, { state: active ? 'installed' : 'available', runtimeState: active ? 'active' : 'not-loaded', error: row.error });
      return;
    }
    this.manifests.set(id, { ...manifest, load: () => this.registry!.frontend!(id, sha256) });
    await this.installOne(id);
    if (row.error) this.refresh(id, { error: row.error });
  }

  async install(id: string): Promise<void> {
    this.ensurePageProjectionLive();
    if (this.external.has(id)) {
      return this.syncCatalog({ id, action: 'install' });
    }
    if (!this.manifests.has(id)) {
      throw new Error(`插件不存在：${id}`);
    }
    this.waiting.delete(id);
    let order: string[];
    try {
      order = installationOrder(id, this.manifests);
    } catch (error) {
      this.refresh(id, { state: "error", runtimeState: "failed", error: String(error) });
      return;
    }
    // 整条链先检查停用意图；不能为了一个已停用的提供者启动它的下游依赖。
    const blocked = order.find((key) => key !== id && (!this.manifests.has(key) || this.disabledPersisted.has(key)));
    if (blocked) {
      this.waitFor(id, blocked, this.disabledPersisted.has(blocked) ? "已停用" : "未提供正式版");
      return;
    }
    for (const dependency of order) {
      if (dependency === id) {
        return this.installOne(id);
      }
      const manifest = this.manifests.get(dependency);
      if (manifest?.hostManaged) {
        continue;
      }
      if (!manifest || this.disabledPersisted.has(dependency)) {
        this.waitFor(id, dependency, manifest ? "已停用" : "未提供正式版");
        return;
      }
      await this.installOne(dependency);
      if (this.entries.get(dependency)?.phase !== "active") {
        this.waitFor(id, dependency, "未就绪");
        return;
      }
    }
  }

  private waitFor(id: string, dependency: string, reason: string): void {
    this.waiting.set(id, dependency);
    this.refresh(id, { state: "available", runtimeState: "pending", error: `等待依赖：${dependency}（${reason}）` });
  }

  private resumeWaiting(dependency: string): void {
    for (const [id, required] of [...this.waiting]) {
      if (required === dependency) {
        void this.install(id).catch((error) => logger.warn("恢复依赖失败", { id, error }));
      }
    }
  }

  private async installOne(id: string): Promise<void> {
    const existing = this.pending.get(id);
    if (existing) return existing;
    const task = this.installNow(id);
    this.pending.set(id, task);
    try {
      await task;
    } finally {
      this.pending.delete(id);
    }
  }

  /**
   * 卸载一个条目。
   *
   * 落库写的是 **`enabled: false`，不是删行** —— 这两件事只在「用户是不是还能改主意」
   * 上不同：
   *
   * - `builtIn`（开机接线）不能卸，市场也没有按钮，所以它不会走到这里；
   * - `defaultEnabled`（构建期带上的业务功能）**必须能关掉并且关掉之后不再自己回来**。
   *   删行做不到这一点：`installBuiltIns()` 的判据是「这条 id 在 `disabledPersisted`
   *   里吗」，而库里没有这一行时它就是「没被关过」，下一次启动又装回来 ——
   *   实测「卸载 → 刷新 → 它自己开着」。写成 `enabled: false` 才留下用户的选择。
   *
   * `config` 一并带上：用户关掉一个配过的插件、过几天再打开，配置应该还在。
   */
  async uninstall(id: string): Promise<void> {
    this.ensurePageProjectionLive();
    if (this.external.has(id)) {
      return this.syncCatalog({ id, action: 'uninstall' });
    }
    const manifest = this.manifests.get(id);
    if (manifest?.builtIn) {
      throw new Error(`内置插件由宿主生命周期管理：${id}`);
    }
    const consumers = [...this.entries.keys()].filter((key) => this.manifests.get(key)?.requires?.includes(id));
    if (consumers.length) {
      this.refresh(id, { error: `请先卸载依赖此插件的条目：${consumers.join("、")}` });
      return;
    }
    this.waiting.delete(id);
    await this.disposeEntry(id);
    this.disabledPersisted.add(id);
    await this.persist({
      id,
      options: {
        name: manifest?.plugin?.name ?? id,
        ...(manifest?.config === undefined ? {} : { config: manifest.config }),
        enabled: false,
        sort: Math.max(0, this.registrationOrder.indexOf(id)),
      },
    });
  }

  /**
   * 读回库里的状态并装载。
   *
   * 整段包在 `quietly()` 里：读回是**单向**的，它装出来的条目正是库里那一行，
   * 再写回去只会把注册顺序算出的 `sort` 与清单默认 `config` 覆盖掉用户的值
   * （见 `quietDepth`）。包在自己身上而不是只包调用点，是因为这段以后还会被
   * 别处调用（比如定时对齐），漏包一次就是一次静默的数据覆盖。
   */
  private async restorePersisted(): Promise<void> {
    // 读回**不写库**，但它会改变「哪些页面该消失」：上一次会话（或另一台设备）里
    // 用户关掉过一个带页面的插件，库里的 `enabled: false` 要让菜单跟着少一行。
    // 而这段跑在 `quietly()` 里，`syncPageVisibility()` 只会更新基线、不广播 ——
    // 所以进这一段之前先取签名，出来之后按它补一次。漏了这一步的症状是
    // 「登录后侧栏还留着已卸载插件的那一行，刷新才消失」。
    const before = this.pageVisibilitySignature();
    await this.quietly(() => this.restorePersistedNow());
    this.publishPageVisibility(before);
  }

  private async restorePersistedNow(): Promise<void> {
    // `registryAllowed()` 已经判过 `registry !== undefined`，但那是另一个方法，
    // 类型收窄跨不过去；这里取一次局部引用，避免 `this.registry.list()` 报「可能为 undefined」。
    const registry = this.registry;
    if (registry === undefined || !this.registryAllowed()) return;
    let rows: readonly PluginRegistryEntry[];
    try {
      rows = await registry.list();
    } catch (error) {
      logger.warn("读取运行期插件注册表失败，继续使用内存状态", { error });
      return;
    }
    this.disabledPersisted.clear();
    for (const row of rows) {
      if (this.external.has(row.id)) continue;
      const manifest = this.manifests.get(row.id);
      if (!manifest) {
        logger.warn("注册表中的插件当前未提供", { pluginId: row.id });
        continue;
      }
      this.manifests.set(row.id, { ...manifest, config: row.config });
      if (!row.enabled) this.disabledPersisted.add(row.id);
    }
    // 库里说「关掉」的条目，运行期也必须真的关掉。
    //
    // 上面那一轮只是把 `enabled: false` 记进 `disabledPersisted`，那只挡住
    // **后面的** `installBuiltIns()` 循环。但登录发生在启动装载**之后**：
    // 这台机器上它早就被装上了，另一台设备/上一次会话关掉它之后，这里只剩一句
    // `disabledPersisted.add(...)`，运行中的 Fiber 一点没动 —— 症状是「插件市场显示
    // 已卸载，侧栏和页面却还能打开，刷新才同意」。`uninstall()` 不能直接调：它会
    // 再写一次库（那是用户动作），这里要的是「按库里那行对齐运行期」，所以只做
    // 停条目这一步，等价于 `uninstall()` 的前半段（`disposeEntry`）。
    //
    // 顺序放在安装循环**之前**：先关掉该关的，再装该装的，避免同一个 id 在一轮里
    // 先被装上又被拆掉。`disposeEntry` 对「本来就没装」的条目是 no-op。
    for (const row of rows) {
      if (this.external.has(row.id)) continue;
      if (row.enabled) continue;
      this.waiting.delete(row.id);
      const manifest = this.manifests.get(row.id);
      if (!manifest || manifest.builtIn || manifest.hostManaged) continue;
      await this.disposeEntry(row.id);
    }
    for (const row of rows) {
      if (this.external.has(row.id)) continue;
      const manifest = this.manifests.get(row.id);
      if (!manifest || !row.enabled || manifest.hostManaged) continue;
      const running = this.entries.get(row.id);
      // 登录前就已经装上的条目：不重新装一遍（那会让运行中的插件闪一下），
      // 只把库里的配置就地写进去。少了这一步，「登录前装上、登录后读回配置」的
      // 插件会一直用到默认配置，直到用户手动重装或刷新页面 —— 而这条路径
      // 正是登录前装配 + 登录后恢复的常态。
      if (running !== undefined && row.config !== undefined) {
        await running.updateConfig(row.config);
        continue;
      }
      if (running !== undefined) continue;
      await this.install(row.id);
    }
  }

  /**
   * 现在能不能读写注册表。
   *
   * 没有注册表就无所谓闸门；有注册表但没给闸门时按「总是可写」处理 ——
   * 单测、独立预览这类没有会话概念的运行形态不该被迫伪造一份「已登录」。
   */
  private registryAllowed(): boolean {
    return this.registry !== undefined && (this.registryGate?.active() ?? true);
  }

  /**
   * 闸门打开后补上登录前攒下的动作。
   *
   * 两件事，顺序不能反：
   *   1. 重放 `pendingPersist`（本次启动装上/卸掉的条目）——先落地「用户做了什么」；
   *   2. `restorePersisted()` 读回库并装载 —— 再对齐「库里说过什么」。
   *
   * 反过来的话，第 2 步先装出来的条目会被第 1 步里同样的 id 再写一遍，
   * 而那份 `EntryChange` 是登录前的快照，`sort` 与 `config` 都还是旧值。
   */
  private async flushPending(): Promise<void> {
    if (!this.registryAllowed()) return;
    const queued = [...this.pendingPersist.values()];
    this.pendingPersist.clear();
    for (const change of queued) await this.persist(change);
    // 重放完再读回：先落地「登录前用户做了什么」，再用库里的值对齐运行中的配置。
    await this.restorePersisted();
  }

  /**
   * 持久化失败只影响下次恢复，不能阻断当前插件的装卸。
   *
   * 闸门关闭期间**不丢弃**这次变更：它进 `pendingPersist`，等登录后重放。
   * 丢弃会让「登录前装上的插件在刷新后消失」，而那条变更本来就是用户动作的结果。
   */
  private async persist(change: EntryChange): Promise<void> {
    if (this.external.has(change.id)) return;
    if (!this.registry) return;
    // 启动 / 读回流程里的安装不是用户动作，不落库（见 `quietDepth`）。
    if (this.quietDepth > 0) return;
    if (!this.registryAllowed()) {
      this.pendingPersist.set(change.id, change);
      return;
    }
    try {
      await this.registry.apply(change);
    } catch (error) {
      logger.warn("写入运行期插件注册表失败", { pluginId: change.id, error });
    }
  }

  private installedChange(id: string): EntryChange {
    const manifest = this.manifests.get(id);
    if (!manifest) throw new Error(`插件不存在：${id}`);
    const options: EntryShape = {
      name: manifest.plugin?.name ?? manifest.id,
      ...(manifest.config === undefined ? {} : { config: manifest.config }),
      enabled: true,
      sort: Math.max(0, this.registrationOrder.indexOf(id)),
    };
    return { id, options };
  }

  /** 查询一个付费插件的授权状态；免费插件始终视为已授权。 */
  async checkEntitlement(id: string): Promise<boolean> {
    const manifest = this.manifests.get(id);
    if (!manifest) throw new Error(`插件不存在：${id}`);
    if (manifest.pricing?.type !== "paid") {
      this.refresh(id, { licenseStatus: "active", entitlement: undefined });
      return true;
    }
    return this.checkPaidEntitlement(manifest);
  }

  /** 打开宿主提供的购买流程；公共包不假设具体支付平台。 */
  async openPurchase(id: string): Promise<void> {
    const manifest = this.manifests.get(id);
    if (!manifest) throw new Error(`插件不存在：${id}`);
    if (manifest.pricing?.type !== "paid") return;
    if (this.entitlementProvider?.openPurchase) {
      await this.entitlementProvider.openPurchase(manifest);
      return;
    }
    const purchaseUrl = manifest.pricing.purchaseUrl;
    if (!purchaseUrl) throw new Error(`插件没有购买入口：${id}`);
    globalThis.window?.open(purchaseUrl, "_blank", "noopener,noreferrer");
  }

  /**
   * 卸载一条条目。
   *
   * 名字里没有 `Fiber`：它已经**不再直接碰 Fiber** —— 卸载是
   * `PluginEntry.dispose()` 的事（先落 outer 的 disposer，再卸 inner）。
   * 叫 `disposeFiber` 会让人以为这里还能拿到 `Fiber` 去 `.dispose()`，
   * 而那正是迁移前那段代码的形状。
   */
  private async disposeEntry(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) return;
    // 先摘表再卸载：`dispose()` 会同步回调 `onChange`，那时条目已经在拆，
    // 继续照它的状态推记录会把卡片闪一下 `installed` 再变 `available`。
    this.entries.delete(id);
    this.installing.delete(id);
    this.persistedFibers.delete(id);
    await entry.dispose();
    this.refresh(id, { state: "available", runtimeState: "disposed", error: undefined });
  }

  /**
   * 装一个条目（或对上一代失败的条目重试一代）。
   *
   * ## 为什么不再是一段 `ctx.plugin()` + `await fiber`
   *
   * 旧实现在 `await fiber` **之前**就把 Fiber 塞进了表里，于是有两处实测出来的坏状态：
   *
   * 1. **插件自己在 `apply()` 里抛错之后，条目永久装不回去**。Fiber 已经在表里，
   *    第二次 `install()` 在第一行「表里已有这个 id 就直接返回」就返回了 ——
   *    按钮从「重试」点成「已安装」，而实现一次都没跑起来（探针实测 attempts 停在 1，
   *    只有先 `uninstall()` 再装才会重试）。
   * 2. **依赖消失再回来之后，`load()` 不会再执行**。旧代码把 `load()` 放在安装流程里，
   *    而重建是 Cordis 自己做的事；于是「远端 chunk 只在第一次拉到过」的插件在依赖
   *    重启后拿到的是上一代的实现对象（探针实测 loads=1、apply 跑了两次）。
   *
   * `createPluginEntry` 同时解决这两条：`load` 是**每一代**的装载动作（重建时自然重跑），
   * 而条目本身在失败后仍然在表里、`retry()` 可用。
   *
   * ## 失败不再往外抛
   *
   * 失败落成记录上的 `state: 'error'` + `error` 文案（面板显示「重试」）。抛出去只会
   * 变成 `@click` 里的未处理拒绝，还会让 `installBuiltIns()` 的循环在一个坏插件上中断 ——
   * 后面那些插件一个都装不上，而用户看到的是「应用起来了一半」。
   */
  private async installNow(id: string): Promise<void> {
    const manifest = this.manifests.get(id);
    if (!manifest) throw new Error(`插件不存在：${id}`);
    if (manifest.hostManaged) {
      throw new Error(`插件由宿主生命周期管理，不能从市场安装：${id}`);
    }
    const existing = this.entries.get(id);
    if (existing !== undefined) {
      // 已经在跑（或正在等依赖）：重复点「安装」不该再造一代。
      if (existing.phase !== "failed") return;
      // 上一代失败了：这才是「重试」该做的事 —— 不先卸载也能重来。
      this.installing.add(id);
      try {
        await existing.retry();
        await existing.whenReady();
      } finally {
        this.installing.delete(id);
      }
      this.observeEntry(existing);
      return;
    }
    const entitled = await this.checkEntitlement(id);
    if (!entitled) return;
    if (manifest.load === undefined && manifest.plugin === undefined) {
      this.refresh(id, {
        state: "available",
        runtimeState: "pending",
        error: "等待插件依赖就绪。",
      });
      return;
    }
    this.refresh(id, {
      state: "installing",
      runtimeState: "pending",
      error: undefined,
    });
    this.installing.add(id);
    const entry = createPluginEntry(this.ctx, {
      id,
      // 依赖门放在**装载动作**上：依赖不在时连远端 chunk 都不拉，依赖回来后才重跑
      // `load()`。靠插件对象自己的 `inject` 只能让内层 PENDING，装载动作不会被重跑。
      ...(manifest.inject === undefined ? {} : { inject: manifest.inject }),
      config: manifest.config,
      // 每一代都重新取一次：远端 chunk、授权后的动态导入都在这层。
      // 返回 `manifest.plugin` 的那一支是编译期插件，取的是同一个对象，重挂即重建。
      load: async () => {
        const plugin = manifest.load ? await manifest.load() : manifest.plugin;
        if (!plugin) throw new Error(`插件没有可装载的实现：${id}`);
        return plugin;
      },
      onChange: (current) => this.observeEntry(current),
    });
    this.entries.set(id, entry);
    // 用户重新装回一个**自己关掉过**的插件：那一行要从 `enabled: false` 里出来，
    // 否则下次启动会按库里那行把它当成「用户不要」而不再装（热插拔只往一个方向生效）。
    // 这一句必须在上面的 `persist(...)` 之前生效，所以放在建条目的地方，而不是等 active。
    this.disabledPersisted.delete(id);
    try {
      // 等「本代有结论」，而不是 `await fiber`：后者对 PENDING（依赖还没来）立刻返回，
      // 对 LOADING 的 inner 又会一直挂着，而我们要的是「装完/失败/在等依赖」三者之一。
      await entry.whenReady();
    } finally {
      this.installing.delete(id);
    }
    this.observeEntry(entry);
  }

  /**
   * 条目的每一次状态/错误变化都从这里落到市场记录上。
   *
   * 单一写入口：依赖消失后的 `pending`、插件 `apply()` 抛错后的 `failed`、
   * `retry()` 之后的 `active`，全都由 `createPluginEntry` 的事件送来。
   * 市场不再自己订阅 Fiber 推状态 —— 两条通道写同一份记录，谁最后写谁生效。
   */
  private observeEntry(entry: PluginEntry): void {
    const id = entry.id;
    if (!this.manifests.has(id)) return;
    const phase = entry.phase;
    const runtimeState = runtimeStateOf(phase);
    const error = entry.error;
    const message =
      error === undefined
        ? undefined
        : error instanceof Error
          ? error.message
          : String(error);
    // 首次安装期间只更新运行态：卡片要停在「安装中」，不能提前显示「已安装」。
    if (this.installing.has(id)) {
      this.refresh(id, { runtimeState, error: message });
      return;
    }
    this.refresh(id, {
      state:
        phase === "disposed"
          ? "available"
          : phase === "failed"
            ? "error"
            : "installed",
      runtimeState,
      error: message,
      ...(phase === "active" ? { licenseStatus: "active" as const } : {}),
    });
    if (phase === "active") {
      this.resumeWaiting(id);
      const fiber = entry.innerFiber;
      if (fiber !== undefined && this.persistedFibers.get(id) !== fiber) {
        this.persistedFibers.set(id, fiber);
        void this.persist(this.installedChange(id));
      }
    }
  }

  private refresh(
    id: string,
    patch: Partial<
      Pick<
        PluginMarketRecord,
        "state" | "runtimeState" | "licenseStatus" | "entitlement" | "error"
      >
    >,
  ): void {
    const manifest = this.manifests.get(id);
    if (!manifest) return;
    const previous = this.records.value.find(
      (record) => record.manifest.id === id,
    );
    const next: PluginMarketRecord = {
      manifest,
      state: previous?.state ?? "available",
      runtimeState: previous?.runtimeState ?? "not-loaded",
      licenseStatus: previous?.licenseStatus ?? "unknown",
      entitlement: previous?.entitlement,
      ...patch,
    };
    this.records.value = [
      ...this.records.value.filter((record) => record.manifest.id !== id),
      next,
    ].sort((left, right) =>
      left.manifest.name.localeCompare(right.manifest.name, "zh-CN"),
    );
    this.syncPageVisibility();
  }

  /**
   * 把「哪些页面该消失」的变化告诉宿主。
   *
   * 只有一件事要做：派发 `MENUS_CHANGED_EVENT`，让菜单装配重跑一次（`useLayoutSession`
   * 监听它）。路由表、`availablePagePaths` 与侧栏都是那次装配写的，所以重新装配就等于
   * 「侧栏少一行 + 直链 404」，不必重建 router，也不需要给端口发失效信号 ——
   * {@link hiddenPageComponents} 本来就是函数式的即时投影，没有缓存快照可失效
   * （对比 `host/router.ts` 的 `export let`，那里才是需要 `notifyResolverChange` 的形状）。
   *
   * 启动期（`quietDepth > 0` 或还没跑完 `installBuiltIns()`）只更新基线、不广播：
   * 那时市场正在按代码清单把条目逐个装上，签名会从「全隐藏」一路变成「全部可见」，
   * 这些中间态既没人看得到，广播出去还会让首屏的菜单重装十几次。
   */
  private syncPageVisibility(): void {
    // 启动期只记基线（见上面 `installBuiltIns()` 的说明）。
    if (this.quietDepth > 0 || !this.bootstrapped) {
      this.lastPageVisibility = this.pageVisibilitySignature();
      return;
    }
    this.publishPageVisibility(this.lastPageVisibility);
  }

  /**
   * 与 `before` 比较，变了就记新基线并广播。
   *
   * `before` 是调用方在**改变发生之前**取的签名，而不是「上一次广播的签名」：
   * `quietly()` 里的读回会把基线一起推平，两者在那种路径上不是同一个值。
   */
  private publishPageVisibility(before: string): void {
    const signature = this.pageVisibilitySignature();
    this.lastPageVisibility = signature;
    if (signature === before) return;
    // 还没跑完启动装载：宿主此时还没装配过菜单，记基线就够了（见 `installBuiltIns()`）。
    if (!this.bootstrapped) return;
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(MENUS_CHANGED_EVENT));
    }
  }

  /** 隐藏集合的稳定签名：排序后用 NUL 拼起来，顺序变化不算变化。 */
  private pageVisibilitySignature(): string {
    return [...this.hiddenPageComponents()].sort().join("\u0000");
  }

  private async checkPaidEntitlement(
    manifest: PluginMarketManifest,
  ): Promise<boolean> {
    const existing = this.entitlementChecks.get(manifest.id);
    if (existing) return existing;

    const task = this.checkPaidEntitlementNow(manifest);
    this.entitlementChecks.set(manifest.id, task);
    try {
      return await task;
    } finally {
      this.entitlementChecks.delete(manifest.id);
    }
  }

  private async checkPaidEntitlementNow(
    manifest: PluginMarketManifest,
  ): Promise<boolean> {
    const pricing = manifest.pricing;
    if (!pricing?.productId) {
      this.refresh(manifest.id, {
        state: "error",
        licenseStatus: "error",
        error: "付费插件缺少 productId",
      });
      return false;
    }
    if (!this.entitlementProvider) {
      this.refresh(manifest.id, {
        state: "locked",
        licenseStatus: "missing",
        error: "宿主尚未提供插件授权服务",
      });
      return false;
    }

    this.refresh(manifest.id, {
      state: "checking",
      licenseStatus: "checking",
      error: undefined,
    });
    try {
      const entitlement = await this.entitlementProvider.check({
        pluginId: manifest.id,
        productId: pricing.productId,
        plan: pricing.plan,
      });
      const active = entitlement.status === "active";
      if (!active) await this.disposeEntry(manifest.id);
      this.refresh(manifest.id, {
        state: active ? "available" : "locked",
        licenseStatus: entitlement.status,
        entitlement,
        error: undefined,
      });
      return active;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.refresh(manifest.id, {
        state: "error",
        licenseStatus: "error",
        error: message,
      });
      return false;
    }
  }
}

export const pluginMarketRuntime: Plugin = {
  name: "plugin-market/runtime",
  inject: ["di"],
  async apply(ctx, config: PluginMarketOptions = {}) {
    await ctx.plugin(PluginMarket, config);
    const market = ctx.get("plugin-market")!;
    ctx.di.bindInstance(PluginMarket, market);
    // 菜单层要问「这个页面归哪个条目、那个条目装没装」。绑定在这里而不是由宿主手写：
    // 市场是自己那张归属表的唯一所有者，宿主重复描述一遍只会漂。
    // 绑定时长跟着本次 apply 的 Fiber —— 市场卸载，端口跟着消失（菜单退回「全部照常显示」）。
    ctx.di.bindInstance(HOST_PLUGIN_MENUS, {
      hiddenPageComponents: () => market.hiddenPageComponents(),
    });
    for (const id of config.autoInstall ?? []) await market.install(id);
  },
};

export { PLUGIN_MARKET_HEADER_ID, pluginMarketHeaderManifest } from "./header-entry.ts";
export { default as PluginMarketPanel } from "./components/PluginMarketPanel.vue";
export { default as PluginMarketLauncher } from "./components/PluginMarketLauncher.vue";
