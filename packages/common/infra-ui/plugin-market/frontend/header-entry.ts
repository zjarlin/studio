import type { Context } from "@deepseek-ai/cordis";
import { HeaderContribution } from "@zjarlin/ui-ports/host";
import PluginMarketLauncher from "./components/PluginMarketLauncher.vue";
import type { PluginMarketManifest } from "../shared/index.ts";

/** 入口插件在市场里的稳定 ID，与贡献点 ID 保持同一个机器键。 */
export const PLUGIN_MARKET_HEADER_ID = "plugin-market/header-entry";

/**
 * 顶栏入口贡献。
 *
 * 不是 `@Single`：它随 `插件市场入口` 这个可装卸条目的 Fiber 存在，
 * 由入口插件的 `apply` 用 `ctx.di.contribute()` 登记；卸载条目时容器自动摘除。
 */
class PluginMarketHeaderContribution extends HeaderContribution {
  readonly id = PLUGIN_MARKET_HEADER_ID;
  readonly component = PluginMarketLauncher;
  // 排在租户选择器（100）之后：同属平台级操作，聚在一起。
  override readonly order = 120;
  readonly className = "header-plugin-market";
}

/**
 * 插件市场入口自身的市场清单。
 *
 * `defaultEnabled: true` 让它随宿主启动自动安装，但**不是** `builtIn`：入口本身也是
 * 可卸载插件，卸载后右上角图标消失，重新安装后入口回来。它向底座贡献图标走的是
 * `@zjarlin/ui-ports/host` 的中性顶栏槽位，因此市场包不需要反向依赖具体布局包。
 */
export const pluginMarketHeaderManifest: PluginMarketManifest = {
  id: PLUGIN_MARKET_HEADER_ID,
  name: "插件市场入口",
  description: "在顶栏提供插件市场的入口按钮。",
  category: "layout",
  publisher: "内置平台",
  builtIn: false,
  defaultEnabled: true,
  plugin: {
    name: PLUGIN_MARKET_HEADER_ID,
    inject: ["di"],
    apply(ctx: Context): void {
      ctx.di.contribute(HeaderContribution, new PluginMarketHeaderContribution());
    },
  },
};
