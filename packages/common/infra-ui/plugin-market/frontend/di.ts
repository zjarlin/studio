// plugin-market 的内核插件：市场的**服务层**由本包自注册。
//
// 这四件事以前写在宿主 `ui/src/cordis-plugins/{plugin-market,page-components,index,providers}.ts`：
//   * 装载 `pluginMarketRuntime` 并把内核清单投影成市场卡片；
//   * 把页面基础组件注册成可装卸的市场条目；
//   * `createVueDiPlugin(root.di)` 与 `@zjarlin/cordis-ext/frontend/vue-app` 的 `vueMountPlugin`；
//   * 装载直接依赖包自注册的 `./cordis-plugin` 与 `MarketPluginStarter`，再 `installBuiltIns()`。
// 市场相关实现全在本包；通用 Vue 生命周期桥接在 `cordis-ext`。宿主只是「把 A 包的实现装进
// A 包的服务」—— 换宿主就得抄一遍。
//
// ## 为什么不用 `dependsOn: [宿主 router.ts 的 RouterCompiletimePlugin]`
//
// `vue-app` 由宿主提供（`App.vue` 属于宿主），包不可能引用那个类。改用 Cordis 原生
// `inject: ['vue-app']`：服务出现即启动，与装配顺序无关；`dependsOn` 写宿主类还会让
// 「包 → 宿主」成为一条上行边，`feature-package-check` 直接判红。
//
import type { Context, Plugin } from "@deepseek-ai/cordis";
import { appConfig } from "@zjarlin/config-center/host";
import { hasSession, sessionRevision } from "@zjarlin/ui-ports/host/auth";
import { watch } from "vue";
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest,
} from "@zjarlin/cordis-ext/frontend";
import { createVueDiPlugin } from "@zjarlin/cordis-ext/frontend/vue";
import { createVueEffectPlugin, vueMountPlugin } from "@zjarlin/cordis-ext/frontend/vue-app";
import { installPageComponents } from "@zjarlin/ui-compose/page-components";
import {
  createPluginMarketRegistration,
  pluginMarketRuntime,
  toPluginCategory,
} from "./index.ts";
import {
  HOST_CORDIS_PLUGINS,
  MarketPluginStarter,
  marketStarterManifest,
  PluginRegistryGate,
  PluginRegistryPort,
} from "../shared/index.ts";
import { pluginMarketHeaderManifest } from "./header-entry.ts";

/** `vue-app` 是本模块唯一需要宿主提供的服务；形状按最小可用面声明。 */
const VUE_APP = "vue-app";

interface VueAppLike {
  use(plugin: unknown, ...options: unknown[]): void;
  mount(target?: string | Element): void;
}

/**
 * 市场运行时 + 内核清单投影。
 *
 * 清单只有一个来源：`getAll(CompiletimePlugin)` 里各插件自报的 `manifest`。
 * 这里只把它们投影进市场记录，宿主不再维护第二份内核清单。
 */
@Single(CompiletimePlugin)
export class PluginMarketCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: "插件市场",
    description: "托管可装卸的前端插件并渲染市场清单。"
  };

  override readonly phase = "after-app" as const;

  override async apply(root: Context): Promise<void> {
    const registry = root.di.get(PluginRegistryPort, { optional: true });
    /**
     * 注册表要等登录之后才读得动、写得进。
     *
     * 市场在 `after-app` 装配，那时还没有会话（登录页自己也是可装卸插件），
     * 而 `/system/runtime-plugin` 只允许超管 —— 早打一次就是一次 401，
     * 并且同一批 401 会在登录页堆成十几条错误提示。这里只把「有没有会话」
     * 这个事实交给市场，市场自己决定何时落盘（见 `PluginRegistryGate`）。
     *
     * 会话与档位都从 `@zjarlin/ui-ports/host/auth` 现读，不在装配期拍快照：
     * 登录、刷新权限、换租户之后同一份门自然给出新答案。
     */
    const gate: PluginRegistryGate = {
      active: () => appConfig.dataMode === "demo" || hasSession(),
      subscribe: (listener) => {
        const stop = watch(sessionRevision, () => listener(), { flush: "sync" });
        return stop;
      },
    };
    await root.plugin(
      pluginMarketRuntime,
      registry === undefined ? {} : { registry, registryGate: gate },
    );
    const market = root.get("plugin-market")!;
    // 市场自身不必作为卡片出现；其余内核插件的清单都在自己的类上。
    const plugins = root.di.getAll(CompiletimePlugin).filter((plugin) => plugin !== this);
    for (const plugin of plugins) {
      // `resolvedManifest` 已带上解析好的 `id`（省略时等于 `manifest.name`）：默认值规则只
      // 存在 `CompiletimePlugin` 一处，这里不要再自己 `{ ...manifest, id }` 拼一遍。
      market.registerHost(plugin.resolvedManifest);
    }

  }
}

/**
 * 页面基础组件。
 *
 * 注册动作 `installPageComponents` 在 `@zjarlin/ui-kit`；**把它包成市场条目**这层在市场包：
 * ui-kit 是最底层能力包（layout、system/*、biz/* 全向下依赖它），让它 import market
 * 就等于 `ui-kit → plugin-market → ui-kit` 一条包级环。市场运行时的最低使用方本来就是市场包
 * 自己的服务，所以「注册成市场条目」在这里而不是在宿主。
 *
 * 条目的 owner 是本插件自己的 Fiber：卸载本插件时市场记录与组件一起回收。
 */
@Single(CompiletimePlugin)
export class PageComponentsCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    id: "host/page-components",
    name: "页面基础组件",
    description: "注册共享页面组件。",
    publisher: "平台 UI",
    builtIn: true
  };

  override readonly phase = "after-app" as const;
  // 两个类都在本文件里，`dependsOn` 不会构成「包 → 宿主」的上行边；写成类引用也比
  // 依赖 `getAll()` 的登记顺序可靠 —— 顺序一变，登记 fiber 会在市场服务出现前创建，
  // `await` 它就成了死等。
  override readonly dependsOn = [PluginMarketCompiletimePlugin];

  override async apply(root: Context): Promise<void> {
    // 取 `resolvedManifest` 而不是自己拼：`category` / `publisher` 省略时由基类补默认值，
    // 这里再写一遍 `?? "内置平台"` 就等于在第二处维护同一份默认值。
    const manifest = this.resolvedManifest;
    await root.plugin(
      createPluginMarketRegistration({
        id: manifest.id,
        name: manifest.name,
        description: manifest.description,
        category: toPluginCategory(manifest.category),
        publisher: manifest.publisher,
        builtIn: true,
        plugin: createVueEffectPlugin(`${this.id}/vue-effect`, (runtime) =>
          installPageComponents(runtime.app),
        ),
      }),
    );
  }
}

/**
 * Inversify 解析器接进 Vue 组件树。
 *
 * `createVueDiPlugin` 就在本包的 peer `@zjarlin/cordis-ext`，没有宿主专属知识。
 *
 * **`inject` 必须同时列出 `di`**：`ctx.di` 只有在该 Fiber 声明了 `'di'` 之后才可读，
 * 缺了会在 `apply` 里抛 `cannot get property "di" without inject`。这个错误由 Cordis 记在
 * Fiber 上、不冒泡到启动流程，于是桥接静默缺席：整个应用看起来起得来（登录页正常，
 * 菜单也能装），但每个用 `useService()` 的页面都在 setup 阶段抛「未装配服务：XxxService」，
 * 路由渲染中断 —— 症状是「点任何菜单都白屏」，控制台只剩 Vue 的
 * `Cannot read properties of null (reading 'component')` 这类二次伤害。
 */
@Single(CompiletimePlugin)
export class VueDiCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: "Vue 依赖注入桥接",
    description: "把唯一的 Inversify 解析器接入 Vue 组件树。"
  };

  override readonly phase = "after-app" as const;

  override apply(root: Context): void {
    root.plugin({
      name: `${this.id}/vue-install`,
      // 两个依赖都要写：`vue-app` 决定何时装，`di` 是 `ctx.di` 的读取许可（见上）。
      inject: [VUE_APP, "di"],
      apply(ctx: Context): void {
        (ctx.get(VUE_APP) as VueAppLike).use(createVueDiPlugin(ctx.di));
      },
    });
  }
}

/**
 * 挂载应用。
 *
 * 必须是 `final`：`after-app` 里各能力包只建好了 `inject: ['vue-app']` 的子 fiber，
 * Cordis 要到当前微任务队列跑完才启动它们；`mount()` 抢在这些 `app.use()` 之前会装出一个
 * 「插件没装上」的应用（Vue 会说 `Need to install with app.use function`）。
 * 由阶段而不是 `dependsOn` 表达「在所有 `after-app` 之后」，所以本插件不需要列出任何类。
 */
@Single(CompiletimePlugin)
export class VueMountCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: "挂载应用",
    description: "在全部插件装载完成后挂载 Vue 应用。"
  };

  override readonly phase = "final" as const;

  override async apply(root: Context): Promise<void> {
    await root.plugin(vueMountPlugin as Plugin);
  }
}

/**
 * 功能包插件：装载宿主真实注册模块交来的 Cordis 插件、`MarketPluginStarter` 与市场内置条目。
 *
 * 三件事全是**市场包自己的知识**：`./di` 的副作用导入把注解 provider 登记进容器，
 * `getAll(MarketPluginStarter)` 与 `installBuiltIns()` 操作的是本包的 `PluginMarket`。
 * 宿主只负责把真实 import 的结果绑定到 {@link HOST_CORDIS_PLUGINS}。
 *
 * ## 两半分别在什么时候求值
 *
 *   1. **副作用**：`ui/src/host/registrations.ts` 顶部为每个直接依赖包的
 *      `exports['./di']` 写一句真实 `import`，`@Single` 就在那一刻登记。它必须早于
 *      `new InversifyUi()` —— 桥接构造时把已登记的元数据一次性装进容器，之后再登记
 *      只是在数组里追加，容器不会回头再读（症状：服务名都在，容器里空的；业务插件一个
 *      都没装上）。
 *   2. **数据**：`cordisPlugins` 数组由同一个注册模块显式 import 每个 `./cordis-plugin`
 *      后绑定到容器。`apply()` 里同步读；容器没有绑定时按空清单处理，单测 / SSR /
 *      别的构建器仍能加载本包的 DI 入口。
 *
 * ## 为什么必须 `final`
 *
 * 它要等所有 `after-app` 的能力包把「装进应用」的子 fiber 建完，否则业务插件会抢在
 * `app.use(ElementPlus)` 之前挂载自己的组件。以前宿主得把十几个内核插件类枚举进
 * `dependsOn`，现在由阶段语义表达。
 *
 * 不再 `dependsOn: [宿主的路由插件]`：那条边原本说明「业务插件的 Vue 组件要
 * 装在路由之后」。路由装进应用由宿主的 `ui/src/host/routing` 在 `after-app` 里
 * **同步 `await`** 完成（`createVuePlugin` 的 Fiber 在那一刻就已经 `apply` 过），
 * `final` 天然晚于它。写宿主类还会让「包 → 宿主」成为一条上行边，
 * `feature-package-check` 判红。
 */
@Single(CompiletimePlugin)
export class FeaturePluginsCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: "功能包插件",
    description: "装载直接依赖包自注册的 Cordis 插件与 Starter。",
  };

  override readonly phase = "final" as const;
  /**
   * 排在 `挂载应用` 之后 —— 与改造前逐字同一顺序。
   *
   * 两者都是 `final`，顺序本来只由 `getAll()` 的登记顺序决定（改造前宿主把 `./index`
   * 排在四个包的 `./di` 之后，于是挂载在前、功能包在后）。那是个隐式契约：谁调换一句
   * import 就换一次装配顺序，而症状是「某些业务插件在市场里点不动」。这里把它写成
   * 显式依赖，顺序与浏览器验收（90 条迁移 → 真登录 → 16 条菜单）时的那一份一致。
   *
   * 为什么不改成「先装功能包、后挂载」：那会把「市场内置条目在 `mount()` 之前装好」
   * 变成一个新的运行期契约，而它没有被任何验收覆盖过。改顺序要有自己的证据，不搭车。
   */
  override readonly dependsOn = [VueMountCompiletimePlugin];

  override async apply(root: Context): Promise<void> {
    // 插件市场入口本身也是可装卸条目：先登记清单，`installBuiltIns()` 再按默认启用装上。
    // 它不写 `builtIn`，所以市场里可以卸载它，右上角图标随它的 Fiber 一起消失。
    await root.plugin(createPluginMarketRegistration(pluginMarketHeaderManifest));
    const cordisPlugins = root.di.get(HOST_CORDIS_PLUGINS, { optional: true }) ?? [];
    for (const plugin of cordisPlugins) await root.plugin(plugin);
    for (const starter of root.di.getAll(MarketPluginStarter)) {
      await root.plugin(createPluginMarketRegistration(marketStarterManifest(starter)));
    }
    // `plugin-market` 的服务在 `after-app` 里**同步**建好了（见本文件 `PluginMarketCompiletimePlugin`）：
    // 这里同步读是确定的，不会拿到 `undefined`。
    await root.get("plugin-market")!.installBuiltIns();
  }
}
