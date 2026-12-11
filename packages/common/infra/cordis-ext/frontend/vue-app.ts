import {
  type App,
  type Plugin as VuePlugin,
} from "vue";
import {
  Context,
  Service,
  type Plugin as CordisPlugin,
} from "@deepseek-ai/cordis";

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

declare module "@deepseek-ai/cordis/lib/types/context" {
  interface Context {
    "vue-app": VueAppRuntime;
    vueApp: VueAppRuntime;
  }
}

export const vueAppPlugin: CordisPlugin = {
  name: "vue/app",
  apply(ctx: Context, config: VueAppOptions) {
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
