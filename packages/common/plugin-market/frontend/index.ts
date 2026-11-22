import {
  shallowRef,
  type App,
  type InjectionKey,
  type Plugin as VuePlugin,
} from "vue";
import {
  Context,
  Service,
  type Fiber,
  type Plugin as CordisPlugin,
} from "@deepseek-ai/cordis";
import {
  normalizePluginManifest,
  type PluginEntitlement,
  type PluginEntitlementCheckInput,
  type PluginEntitlementProvider,
  type PluginLicenseStatus,
  type PluginMarketManifest,
  type PluginMarketOptions,
  type HostPluginManifest,
  type PluginMarketRecord,
  type PluginMarketState,
  type PluginRuntimeState,
  toPluginCategory,
} from "../shared/index.ts";

export * from "../shared/index.ts";

export interface VueAppOptions {
  readonly app: App;
  readonly mountTarget?: string | Element;
}

/** 被 Cordis 托管的 Vue 应用实例。 */
export class VueAppRuntime extends Service {
  static provide = "vue-app";

  readonly app: App;
  readonly mountTarget: string | Element | undefined;
  private mounted = false;

  constructor(ctx: Context, config: VueAppOptions) {
    super(ctx, VueAppRuntime.provide);
    if (!config?.app) throw new Error("vue-app 插件缺少 app");
    this.app = config.app;
    this.mountTarget = config.mountTarget;
    ctx.effect(
      () => () => {
        if (this.mounted) this.unmount();
      },
      "vue-app.unmount",
    );
  }

  use(plugin: VuePlugin, ...options: unknown[]): void {
    this.app.use(plugin, ...options);
  }

  provide(key: unknown, value: unknown): void {
    this.app.provide(key as string | symbol, value);
  }

  mount(target = this.mountTarget): void {
    if (!target) throw new Error("vue-app.mount 缺少 mountTarget");
    if (this.mounted) return;
    this.app.mount(target);
    this.mounted = true;
  }

  unmount(): void {
    if (!this.mounted) return;
    this.app.unmount();
    this.mounted = false;
  }
}

declare module "@deepseek-ai/cordis" {
  interface Context {
    "vue-app": VueAppRuntime;
    vueApp: VueAppRuntime;
    "plugin-market": PluginMarket;
    pluginMarket: PluginMarket;
  }
}

export const vueAppPlugin: CordisPlugin = {
  name: "vue/app",
  apply(ctx, config: VueAppOptions) {
    ctx.plugin(VueAppRuntime, config);
  },
};

/** 把一次 Vue `app.use()` 变成一个可卸载的 Cordis 插件。 */
export function createVuePlugin(
  name: string,
  plugin: VuePlugin,
  ...options: unknown[]
): CordisPlugin {
  return {
    name,
    inject: ["vue-app"],
    apply(ctx) {
      const runtime = ctx.get("vue-app")!;
      runtime.use(plugin, ...options);
      const uninstall = (
        plugin as VuePlugin & { uninstall?: (app: App) => void | Promise<void> }
      ).uninstall;
      if (uninstall) {
        ctx.effect(
          () => () => uninstall(runtime.app),
          `vue-plugin.dispose(${name})`,
        );
      }
    },
  };
}

/** 把已有宿主初始化函数纳入 Vue/Cordis 生命周期。 */
export function createVueEffectPlugin(
  name: string,
  setup: (
    runtime: VueAppRuntime,
  ) =>
    | void
    | (() => void | Promise<void>)
    | Promise<void | (() => void | Promise<void>)>,
): CordisPlugin {
  return {
    name,
    inject: ["vue-app"],
    async apply(ctx) {
      const cleanup = await setup(ctx.get("vue-app")!);
      if (cleanup) ctx.effect(() => cleanup, `vue-effect.dispose(${name})`);
    },
  };
}

export const vueMountPlugin: CordisPlugin = {
  name: "vue/mount",
  inject: ["vue-app"],
  apply(ctx) {
    ctx.get("vue-app")!.mount();
  },
};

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
): CordisPlugin {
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
}): CordisPlugin {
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
  private readonly manifests = new Map<string, PluginMarketManifest>();
  private readonly registrationOrder: string[] = [];
  private readonly fibers = new Map<string, Fiber>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly entitlementChecks = new Map<string, Promise<boolean>>();
  private readonly entitlementProvider: PluginEntitlementProvider | undefined;
  private readonly registrationRuntimes = new WeakMap<object, string>();
  private readonly implementationRuntimes = new WeakMap<object, string>();
  private readonly registrationOwners = new Map<string, Fiber>();
  private readonly placeholders = new Set<string>();

  constructor(ctx: Context, config: PluginMarketOptions = {}) {
    super(ctx, PluginMarket.provide);
    this.entitlementProvider = config.entitlementProvider;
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
    for (const entry of config.entries ?? []) this.register(entry);
  }

  register(manifest: PluginMarketManifest, owner: Context = this.ctx): void {
    const normalizedManifest = normalizePluginManifest(manifest);
    const existing = this.manifests.get(normalizedManifest.id);
    if (existing) {
      const wasPlaceholder = this.placeholders.has(normalizedManifest.id);
      const sameRegistration =
        this.registrationOwners.get(normalizedManifest.id) === owner.fiber;
      if (
        !this.placeholders.has(normalizedManifest.id) &&
        !sameRegistration &&
        existing !== normalizedManifest
      ) {
        throw new Error(`插件重复注册：${normalizedManifest.id}`);
      }
      this.manifests.set(normalizedManifest.id, normalizedManifest);
      this.placeholders.delete(normalizedManifest.id);
      this.refresh(normalizedManifest.id, {
        runtimeState: this.registrationState(normalizedManifest.id),
      });
      this.bindRegistrationOwner(normalizedManifest.id, owner);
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
    this.registrationOrder.push(normalizedManifest.id);
    this.refresh(normalizedManifest.id, {
      state: "available",
      runtimeState: "not-loaded",
    });
    this.bindRegistrationOwner(normalizedManifest.id, owner);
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
  registerHost(manifest: HostPluginManifest): void {
    const normalized = normalizePluginManifest({
      ...manifest,
      category: toPluginCategory(manifest.category),
      builtIn: true,
      hostManaged: true,
    });
    if (this.manifests.has(normalized.id)) {
      this.manifests.set(normalized.id, normalized);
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
        await this.disposeFiber(id);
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
    if (this.fibers.has(metadata.id)) return;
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

  private observeRuntimeState(fiber: Fiber): void {
    const runtime = fiber.runtime;
    if (!runtime) return;
    const implementationId = this.implementationRuntimes.get(runtime);
    if (implementationId) {
      this.refresh(implementationId, {
        runtimeState: pluginRuntimeStateOf(fiber),
      });
      return;
    }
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
    if (this.fibers.has(id))
      throw new Error(`插件仍在运行，不能移除清单：${id}`);
    this.manifests.delete(id);
    this.registrationOwners.delete(id);
    this.placeholders.delete(id);
    this.entitlementChecks.delete(id);
    const index = this.registrationOrder.indexOf(id);
    if (index >= 0) this.registrationOrder.splice(index, 1);
    this.records.value = this.records.value.filter(
      (record) => record.manifest.id !== id,
    );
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
    for (const id of [...this.registrationOrder]) {
      const manifest = this.manifests.get(id);
      if (!manifest || manifest.hostManaged) continue;
      if (manifest.builtIn || manifest.defaultEnabled) await this.install(id);
    }
  }

  async install(id: string): Promise<void> {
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

  async uninstall(id: string): Promise<void> {
    if (this.manifests.get(id)?.builtIn) {
      throw new Error(`内置插件由宿主生命周期管理：${id}`);
    }
    await this.disposeFiber(id);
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

  private async disposeFiber(id: string): Promise<void> {
    const fiber = this.fibers.get(id);
    if (!fiber) return;
    await fiber.dispose();
    this.fibers.delete(id);
    this.refresh(id, { state: "available", runtimeState: "disposed" });
  }

  private async installNow(id: string): Promise<void> {
    const manifest = this.manifests.get(id);
    if (!manifest) throw new Error(`插件不存在：${id}`);
    if (manifest.hostManaged) {
      throw new Error(`插件由宿主生命周期管理，不能从市场安装：${id}`);
    }
    if (this.fibers.has(id)) return;
    const entitled = await this.checkEntitlement(id);
    if (!entitled) return;
    this.refresh(id, {
      state: "installing",
      runtimeState: "pending",
      error: undefined,
    });
    try {
      const plugin = manifest.load ? await manifest.load() : manifest.plugin;
      if (!plugin) {
        this.refresh(id, {
          state: "available",
          runtimeState: "pending",
          error: "等待插件依赖就绪。",
        });
        return;
      }
      const fiber = this.ctx.plugin(plugin, manifest.config);
      this.fibers.set(id, fiber);
      if (fiber.runtime) this.implementationRuntimes.set(fiber.runtime, id);
      this.refresh(id, {
        state: "installing",
        runtimeState: pluginRuntimeStateOf(fiber),
        licenseStatus: "active",
        error: undefined,
      });
      await fiber;
      this.refresh(id, {
        state: "installed",
        runtimeState: pluginRuntimeStateOf(fiber),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const fiber = this.fibers.get(id);
      this.refresh(id, {
        state: "error",
        runtimeState: fiber ? pluginRuntimeStateOf(fiber) : "failed",
        error: message,
      });
      throw error;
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
      if (!active) await this.disposeFiber(manifest.id);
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

export const PLUGIN_MARKET_KEY: InjectionKey<PluginMarket> = Symbol.for(
  "zjarlin.plugin-market",
);

export const pluginMarketRuntime: CordisPlugin = {
  name: "plugin-market/runtime",
  inject: ["vue-app"],
  async apply(ctx, config: PluginMarketOptions = {}) {
    await ctx.plugin(PluginMarket, config);
    const market = ctx.get("plugin-market")!;
    ctx.get("vue-app")!.provide(PLUGIN_MARKET_KEY, market);
    for (const id of config.autoInstall ?? []) await market.install(id);
  },
};

export { default as PluginMarketPanel } from "./components/PluginMarketPanel.vue";
export { default as PluginMarketLauncher } from "./components/PluginMarketLauncher.vue";
