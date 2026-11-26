import { defineAsyncComponent, defineComponent, h } from "vue";
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
import { Coin } from "@element-plus/icons-vue";
import { ElIcon } from "element-plus";
import {
  LayoutHeaderContribution,
  OPEN_SETTINGS,
  SettingsTabContribution,
} from "@zjarlin/layout";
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

const tab = "configuration-center";
const CONFIG_CENTER_TITLE = "配置中心";
const visible = () => {
  const session = getSessionState();
  return (
    !!session.accessToken &&
    !session.signedOut &&
    session.roles?.includes("super_admin") === true &&
    getTenantId() === getVisitTenantId()
  );
};

const HeaderButton = defineComponent({
  setup() {
    const open = useService(OPEN_SETTINGS, { optional: true });
    return () =>
      visible() && open
        ? h(
            "button",
            {
              type: "button",
              class: "icon-button",
              title: CONFIG_CENTER_TITLE,
              "aria-label": CONFIG_CENTER_TITLE,
              onClick: () => open(tab),
            },
            [h(ElIcon, () => h(Coin))],
          )
        : null;
  },
});

/** 顶栏按钮：把配置中心页签做成一个入口。 */
class DatabaseHeaderContribution extends LayoutHeaderContribution {
  readonly id = tab;
  readonly component = HeaderButton;
  override readonly order = 110;
}

/** 设置页签：管理数据库、对象存储和运行期环境键值。 */
class DatabaseSettingsTabContribution extends SettingsTabContribution {
  readonly id = tab;
  readonly title = CONFIG_CENTER_TITLE;
  readonly visible = visible;
  readonly managesOwnSave = true;
  readonly component = defineAsyncComponent(() => import("./ConfigCenter.vue"));
}

@Single(MarketPluginStarter)
export class DatabaseSettingsStarter extends MarketPluginStarter {
  override readonly manifest = {
    id: "database-settings/connection",
    name: CONFIG_CENTER_TITLE,
    category: "layout",
    builtIn: true,
    description: "管理数据库、对象存储和运行期环境键值。",
  } as const;
  override readonly inject = ["di"];

  override apply(ctx: PluginContext): void {
    // 两条贡献写进同一个容器、随本插件 Fiber 卸载；不存在第二个注册表。
    ctx.di.contribute(
      LayoutHeaderContribution,
      new DatabaseHeaderContribution(),
    );
    ctx.di.contribute(
      SettingsTabContribution,
      new DatabaseSettingsTabContribution(),
    );
  }
}
