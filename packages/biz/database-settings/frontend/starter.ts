import { defineAsyncComponent } from "vue";
import { SettingsTabContribution } from "@zjarlin/layout";
import { Single } from "@zjarlin/cordis-ext/frontend";
import {
  MarketPluginStarter,
  type PluginContext,
} from "@zjarlin/plugin-market/shared";
import {
  getSessionState,
  getTenantId,
  getVisitTenantId,
} from "@zjarlin/system-auth/session";
import { labels } from "./messages.ts";

/**
 * 配置中心**只有一个入口**：顶栏齿轮 → 设置中心 → 「配置中心」页签。
 *
 * 这里曾经还有一条 `LayoutHeaderContribution`（数据库图标，点它 `OPEN_SETTINGS('configuration-center')`），
 * 于是顶栏并排两个图标、点开是同一个抽屉的同一个页签 —— 用户看到的是「两份设置中心」，
 * 既不知道该点哪个，也看不出它们其实是一回事。
 *
 * 判据：**顶栏图标位留给「不同目的地」**（租户、插件市场、设置中心自己）。同一个目的地
 * 不做第二个快捷键 —— 想缩短路径就改页签标题或排序，不要再加一个按钮。反方向的例子是
 * `scada-runtime` 的已发布页：它有 `OPEN_SETTINGS` 但没有顶栏图标，因为那是页面内的动作，
 * 不是壳的入口。
 *
 * 注意「一个入口」说的是**顶栏**，不是「只能有一个页签」：下面两个页签是同一入口里的
 * 两件事（改业务库连接 / 改运行期环境键值），它们各自对应的后端能力都在，缺一个就等于
 * 那块能力没有 UI。
 */
const CONFIG_CENTER_TAB = "configuration-center";
const CONFIG_CENTER_TITLE = "配置中心";
const DATABASE_CONNECTION_TAB = "database-connection";
/** 只有宿主租户的超级管理员能改实例级配置：页签自己对会话收敛，别处不再判一遍。 */
const visible = () => {
  const session = getSessionState();
  return (
    !!session.accessToken &&
    !session.signedOut &&
    session.roles?.includes("super_admin") === true &&
    getTenantId() === getVisitTenantId()
  );
};

/** 设置页签：管理数据库、对象存储和运行期环境键值。 */
class ConfigCenterTabContribution extends SettingsTabContribution {
  readonly id = CONFIG_CENTER_TAB;
  readonly title = CONFIG_CENTER_TITLE;
  readonly visible = visible;
  readonly managesOwnSave = true;
  readonly component = defineAsyncComponent(() => import("./ConfigCenter.vue"));
}

/**
 * 设置页签：主业务库的启动连接（`/system/database-connection`）。
 *
 * 与配置中心分两个页签而不是合一个：这条路径会先做连通性自检、再原子替换覆盖文件，
 * 写的是「下次启动连哪个库」的部署事实；配置中心那张表是 `infra_config` 的键值，
 * 两者的写入面、失败模式与生效时机都不同，混在一页里只能靠表格再分一次类。
 */
class DatabaseConnectionTabContribution extends SettingsTabContribution {
  readonly id = DATABASE_CONNECTION_TAB;
  readonly title = labels.title;
  readonly visible = visible;
  readonly managesOwnSave = true;
  /** 排在配置中心（0）之后：先看「能改什么」，再看「连的是哪个库」。 */
  override readonly order = 10;
  readonly component = defineAsyncComponent(
    () => import("./ConnectionSettings.vue"),
  );
}

@Single(MarketPluginStarter)
export class DatabaseSettingsStarter extends MarketPluginStarter {
  override readonly manifest = {
    // `id` 保持旧值：市场的「已卸载」记录按 id 持久化，改名等于给老用户留一条孤立的记录；
    // 它只出现在内置条目的清单里，不是页签身份。
    id: "database-settings/connection",
    name: "数据库设置",
    category: "layout",
    builtIn: true,
    description: "在设置中心维护数据库连接、对象存储与运行期环境键值。",
  } as const;
  override readonly inject = ["di"];

  override apply(ctx: PluginContext): void {
    // 贡献写进容器的多绑定、随本插件 Fiber 卸载；不存在第二个注册表。
    // 这里只有页签：入口是壳的齿轮，不是本包的按钮。
    ctx.di.contribute(
      SettingsTabContribution,
      new ConfigCenterTabContribution(),
    );
    ctx.di.contribute(
      SettingsTabContribution,
      new DatabaseConnectionTabContribution(),
    );
  }
}
