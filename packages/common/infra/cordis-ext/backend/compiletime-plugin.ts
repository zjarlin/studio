import type { Context, Plugin as CordisPlugin } from "@deepseek-ai/cordis";

import {
  activationOf,
  evaluateBuildTimeActivation,
  explainActivation,
  type ActivationSpec,
} from "./activation.ts";
import { activationContext } from "./activation-context.ts";

/**
 * 装配阶段，按数组顺序执行。
 *
 * - `provide`：只绑端口。必须早于 `before-app`，因为配置中心构造期就会解析端口。
 * - `before-app`：建运行期配置、会话、i18n 实例这类「应用起来之前就要有」的东西。
 * - `after-app`：把能力装进应用（Vue 插件、端口 provide、市场卡片）。
 * - `final`：所有 `after-app` 插件都已 `apply` 完成之后才跑的收尾（装载业务插件、`mount()`）。
 *
 * 加 `final` 是为了让「最后一个」不靠枚举：以前宿主得把十几个内核插件类写进
 * `dependsOn` 才能保证「业务插件在它们之后装载」，于是每搬一个插件进能力包，
 * 宿主就得改一次清单。有了 `final`，「在所有 `after-app` 之后」就是阶段语义本身。
 */
const phases = ["provide", "before-app", "after-app", "final"] as const;
export type CompiletimePluginPhase = (typeof phases)[number];

export type CompiletimePluginType = abstract new (
  ...args: any[]
) => CompiletimePlugin<any, any>;

/** 省略 `manifest.category` 时的默认分类：编译进宿主的插件默认是平台接线。 */
export const DEFAULT_COMPILETIME_PLUGIN_CATEGORY = "platform";

/** 省略 `manifest.publisher` 时的默认发布者：编译期插件随宿主一起构建。 */
export const DEFAULT_COMPILETIME_PLUGIN_PUBLISHER = "内置平台";

/**
 * 编译期插件的市场描述。
 *
 * 插件在继承 `CompiletimePlugin` 时就写清楚自己是谁；市场只读 `getAll(CompiletimePlugin)`
 * 渲染这些字段，不再单独维护一份 `id/name/description` 清单。
 * `category` 用字符串而不是联合类型：市场包拥有分类词表，生命周期契约不反向依赖它。
 */
export interface CompiletimePluginManifest {
  /**
   * 稳定身份；市场记录、诊断输出都用它。
   *
   * 省略时等于 `name`：`name` 本来就必填，市场卡片也只认它，再抄一遍 `id` 只是重复。
   * 需要机器可读、跟显示文案解耦的键（`host/request`）时显式声明。
   *
   * 不能拿类名当默认值：生产构建会把类名压成 `vo`、`SH` 这类短名（实测），
   * 派出来的 id 既不可读也不跨构建稳定，不同 chunk 之间还可能撞成同一个短名。
   */
  readonly id?: string;
  readonly name: string;
  readonly description: string;
  /**
   * 市场分类；省略时按 `DEFAULT_COMPILETIME_PLUGIN_CATEGORY`（平台类）。
   *
   * 只有「布局 / 系统 / 开发工具」这类确实落到别的分组时才要写：编译进宿主的插件
   * 绝大多数是平台接线，每份清单都抄一遍 `category: 'platform'` 只是噪音。
   */
  readonly category?: string;
  /**
   * 发布者；省略时按 `DEFAULT_COMPILETIME_PLUGIN_PUBLISHER`（内置平台）。
   *
   * 编译期插件随宿主一起构建，作者默认就是平台本身；业务包要区分来源才显式写。
   */
  readonly publisher?: string;
  readonly version?: string;
  /** 内置插件由宿主生命周期管理，用户不能在市场里装卸。 */
  readonly builtIn?: boolean;
}

/**
 * `resolvedManifest` 的形状：身份与可选展示字段都已补上默认值。
 *
 * 单独起名是为了让消费方（市场投影、验收夹具）可以标注「我拿到的是解析后的清单」，
 * 而不是再写一遍 `CompiletimePluginManifest & { readonly id: string }`。
 */
export type ResolvedCompiletimePluginManifest = CompiletimePluginManifest & {
  readonly id: string;
  readonly category: string;
  readonly publisher: string;
};

/**
 * 编译进宿主的生命周期插件。
 *
 * 具体能力直接实现这个契约，组合根只负责从 DI `getAll()` 取出并应用，
 * 不再维护一个聚合式 host runtime 或逐项插件清单。
 */
export abstract class CompiletimePlugin<
  Ctx extends Context = Context,
  Config = void,
> {
  /**
   * 是否参与装配；`resolveCompiletimePluginOrder` 先按它过滤。
   *
   * 注解写成 `boolean` 而不是让 TS 推断：字段初始化为 `true` 时推断结果是**字面量类型**
   * `true`，任何子类再写 `override readonly enabled = <表达式>` 都会被判 TS2416
   * （`boolean` 不可赋给 `true`）。「按条件决定装不装」是插件的合法形态（曾由宿主的
   * 构建期开关使用，实测 `vue-tsc` 报 TS2416），所以这里必须显式放宽成 `boolean`，
   * 而不是让推断把基类钉死成字面量 `true`。
   */
  readonly enabled: boolean = true;
  /**
   * 装配阶段。默认 `after-app`（「把能力装进应用」是绝大多数插件的形态）。
   *
   * 用 `final` 表达「等所有 `after-app` 都装完」：装载业务插件、`mount()` 这类收尾动作
   * 以前得把十几类内核插件枚举进 `dependsOn`，每搬一个插件进能力包就要改一次宿主清单。
   * 阶段语义把它变成一次性契约 —— `final` 自己不再需要列出任何类。
   *
   * 注意 `final` 的**执行**语义：`apply()` 是顺序 `await` 的，同步返回即视为完成。
   * 因此 `final` 里读的服务必须是**确定已提供**的：需要 `vue-app` 这类由后续插件提供的服务时，
   * 用 `root.plugin({ inject: [...] })` 建子 fiber（Cordis 会等到就绪才启动），
   * 不要 `root.get(...)` 同步读 —— 那时它可能还在加载中，得到的是 `undefined`。
   */
  readonly phase: CompiletimePluginPhase = "after-app";
  /**
   * 依赖的其它编译期插件。
   *
   * 保持实例字段（不是 getter）：子类用 `override readonly dependsOn = [...]` 覆盖时
   * 由 TypeScript 的 TS2610 校验「基类是字段、子类也是字段」；若基类写成 getter，
   * 每个子类的字段覆盖都会被判为不兼容。写成 getter 的基类还会把子类原型上的
   * `get dependsOn()` 静默遮蔽成空数组（实测），循环依赖因此检测不到。
   */
  readonly dependsOn: readonly CompiletimePluginType[] = [];

  /**
   * 激活条件（`@Profile` / `@ConditionalOnProperty` / `@ConditionalOnRole` 等注解写入）。
   *
   * 与 `enabled` 的分工：`enabled` 是**写死的**布尔（历史写法，编译期就定了），
   * `activation` 是**声明**——由环境在排序期与 `apply` 前各求值一次，
   * 于是「dev 才装」「配置开了才装」「超管才装」都不需要宿主再写判断函数。
   * 两者是 AND：显式 `enabled = false` 仍然最优先。
   */
  get activation(): ActivationSpec {
    return activationOf(this.constructor);
  }

  /**
   * `apply` 之前按**完整条件**复核一次（配置 / 角色 / 会话 / 演示）。
   *
   * 组合根在调用 `apply()` 前问这一句；不通过就不装载，且不需要宿主写任何判断。
   * 排序期已经剪过一次档位，这里不再重复它的语义，只是补上「登录后才知道」的那部分。
   */
  shouldApply(): boolean {
    return (
      this.enabled &&
      explainActivation(this.activation, activationContext()).active
    );
  }

  /** 同 `shouldApply()`，保留短名以便诊断输出与市场投影复用。 */
  isActive(): boolean {
    return this.shouldApply();
  }

  /** 不激活的原因；激活时返回 undefined。替代 Spring 的 ConditionEvaluationReport。 */
  inactiveReason(): string | undefined {
    if (!this.enabled) return "插件显式 enabled=false";
    return explainActivation(this.activation, activationContext()).reason;
  }

  /** 市场条目与启动诊断共用的身份；`id` 与 `name` 至少要有一个。 */
  abstract readonly manifest: CompiletimePluginManifest;

  /**
   * 身份：优先 `manifest.id`，否则就是 `manifest.name`。
   *
   * 默认值必须来自字符串字面量。类名、`constructor.name`、`Function#toString` 在生产
   * 构建里都被压成 `vo`、`SH`（实测 `IDS ["vo","yo"]`）：派生出的 id 不可读、不跨构建
   * 稳定，不同 chunk 还可能撞成同一个短名，让启动直接报 id 冲突。
   */
  get id(): string {
    return this.manifest.id ?? this.manifest.name;
  }

  /**
   * 带已解析 `id` / `category` / `publisher` 的清单，给市场之类需要完整身份的消费方。
   *
   * 宿主投影和夹具都取这一份：任何地方自己 `{ ...manifest, id: plugin.id }` 都会在
   * 忘记补 `id` 时静默产出一条 `id: undefined` 的市场记录，而 `id` 现在默认省略。
   * 省略的 `category` / `publisher` 也在这里一次性补齐 —— 默认值只定义一处，
   * 调用方不必各自写 `?? '内置平台'`。
   */
  get resolvedManifest(): ResolvedCompiletimePluginManifest {
    return {
      ...this.manifest,
      id: this.id,
      category: this.manifest.category ?? DEFAULT_COMPILETIME_PLUGIN_CATEGORY,
      publisher:
        this.manifest.publisher ?? DEFAULT_COMPILETIME_PLUGIN_PUBLISHER,
    };
  }

  /**
   * 转成 Cordis 对象插件；闭包保留当前实例，避免 Cordis 调用解构后的方法时丢失 this。
   *
   * `inject` 由调用方决定：`applyCompiletimePlugins()` 会传 `['di']`，因为每个节点
   * 都在自己的子 fiber 里运行，而 `ctx.di` 只有在 Fiber 声明了该依赖后才可读。
   * 直接 `ctx.plugin(plugin.toCordisPlugin())` 的用例不读 DI 时可以不传。
   */
  toCordisPlugin(options: { readonly inject?: readonly string[] } = {}): CordisPlugin<Config> {
    const plugin = this;
    return {
      name: plugin.id,
      ...(options.inject === undefined ? {} : { inject: [...options.inject] }),
      apply(ctx: Context, config: Config) {
        return plugin.apply(ctx as Ctx, config);
      },
    };
  }

  abstract apply(root: Ctx, config?: Config): void | Promise<void>;
}

/**
 * 报错用：说清是哪个插件。
 *
 * 默认 id 就是 `name`，所以冲突要么是两个插件重名，要么是显式 `id` 抄了两遍；
 * 带上「名字 + 显式 id」才能一眼看出该改哪边。类名在这里帮不上忙——生产构建里它是短名。
 */
function describePlugin(plugin: CompiletimePlugin<any, any>): string {
  const { name, id } = plugin.manifest;
  return id === undefined ? `name=${name}` : `name=${name}（id=${id}）`;
}

/** 按启用状态和依赖关系解析插件顺序；无依赖插件保持 DI getAll() 的稳定顺序。 */
export function resolveCompiletimePluginOrder<
  P extends CompiletimePlugin<any, any>,
>(plugins: Iterable<P>): P[] {
  // 排序只按**构建期可知**的条件剪枝（档位 / 演示模式）：登录前的产物里没有配置与角色，
  // 拿完整条件判会把「超管可见」的插件全部误删，且登录后无法恢复。
  // 配置与角色的复核发生在 `apply` 之前（见 `shouldApply()`）。
  const enabled = [...plugins].filter(
    (plugin) =>
      plugin.enabled &&
      evaluateBuildTimeActivation(plugin.activation, activationContext()),
  );
  const pluginsByType = new Map<CompiletimePluginType, P>();
  // `id` 省略时等于 `name`，所以重名和显式 id 撞车是同一个问题：
  // 市场记录和诊断输出会互相覆盖，而只报一个名字时极难查。
  const ids = new Map<string, P>();
  for (const plugin of enabled) {
    const type = plugin.constructor as CompiletimePluginType;
    if (pluginsByType.has(type)) {
      throw new Error(`编译时插件重复注册: ${plugin.id}`);
    }
    pluginsByType.set(type, plugin);
    const existing = ids.get(plugin.id);
    if (existing && existing !== plugin) {
      throw new Error(
        `编译时插件 id 冲突: ${plugin.id}，来自 ${describePlugin(existing)} 和 ${describePlugin(plugin)}。` +
          "默认 id 就是 manifest.name，重名的插件请显式写 manifest.id。",
      );
    }
    ids.set(plugin.id, plugin);
  }

  for (const plugin of enabled) {
    const missing = plugin.dependsOn.filter(
      (dependency) => !pluginsByType.has(dependency),
    );
    if (missing.length > 0) {
      throw new Error(
        `编译时插件 ${plugin.id} 缺少依赖: ${missing.map((dependency) => dependency.name).join(", ")}`,
      );
    }
  }

  const state = new Map<CompiletimePluginType, "visiting" | "visited">();
  const path: CompiletimePluginType[] = [];
  const ordered: P[] = [];

  const visit = (type: CompiletimePluginType): void => {
    const plugin = pluginsByType.get(type);
    if (!plugin) {
      throw new Error(`编译时插件依赖未注册: ${type.name}`);
    }
    const current = state.get(type);
    if (current === "visited") return;
    if (current === "visiting") {
      const cycleStart = Math.max(path.indexOf(type), 0);
      const cycle = [...path.slice(cycleStart), type]
        .map((item) => item.name)
        .join(" -> ");
      throw new Error(`编译时插件存在循环依赖: ${cycle}`);
    }

    state.set(type, "visiting");
    path.push(type);
    for (const dependency of plugin.dependsOn) {
      if (
        phases.indexOf(pluginsByType.get(dependency)!.phase) >
        phases.indexOf(plugin.phase)
      ) {
        throw new Error(
          `编译时插件 ${plugin.id} 不能依赖后续阶段的 ${dependency.name}`,
        );
      }
      visit(dependency);
    }
    path.pop();
    state.set(type, "visited");
    ordered.push(plugin);
  };

  for (const phase of phases) {
    for (const plugin of enabled) {
      if (plugin.phase === phase)
        visit(plugin.constructor as CompiletimePluginType);
    }
  }
  return ordered;
}
