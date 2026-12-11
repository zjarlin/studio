import { evaluateActivation } from "@zjarlin/cordis-ext/frontend";
import { getServiceOptional } from "@zjarlin/cordis-ext/resolver";
import { HOST_CONFIG } from "@zjarlin/config-center/shared";
import { getSessionState } from "@zjarlin/system-auth/session";
import { DEVTOOLS_ACTIVATION } from "./activation.ts";

/**
 * 设置页「是否显示开发者工具这一段」。
 *
 * 与装配用的是**同一份声明**（`./activation.ts` 的 `DEVTOOLS_ACTIVATION`）与同一个求值器，
 * 所以不存在第二份「谁能看」的判断——这个仓库反复踩过「插件装了、入口没有」的坑。
 *
 * 不 import `./di.ts`：那样会把 `@Single(CompiletimePlugin)` 的登记带进 UI 组件的
 * 求值路径，宿主没装这个包也会在容器里多出一个插件。
 */
export const devtoolsVisible = (): boolean => {
  const port = getServiceOptional(HOST_CONFIG) as
    | { appConfig?: Record<string, unknown> }
    | undefined;
  const config = port?.appConfig;
  return evaluateActivation(DEVTOOLS_ACTIVATION, {
    profile: import.meta.env.MODE,
    config,
    roles: getSessionState().roles ?? [],
    demo: config?.dataMode === "demo",
  });
};
