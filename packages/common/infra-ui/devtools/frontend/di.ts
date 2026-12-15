// 本包的自注册入口：宿主 `package.json` 加一行依赖，宿主真实注册模块（`ui/src/host/registrations.ts`） 就会为
// 这一句生成副作用 import，组合根 `getAll(CompiletimePlugin)` 随即拿到下面的插件。
// 宿主不再写「读哪个配置、认哪个角色、什么时候装钩子」——那是本包的知识。
//
// 激活条件全是**声明**（注解），不是宿主侧的手写判断：
//
// | 声明 | Spring 等价物 | 作用 |
// | --- | --- | --- |
// | `properties: devtools.enabled` | `@ConditionalOnProperty` | 后端运行期配置关掉即不装 |
// | `rolesFromConfig: devtools.roles` | `@ConditionalOnExpression` | 默认仅超管，可被配置改 |
// | `requiresSession` | 无直接等价物 | 没有登录会话就不装（演示模式按平台惯例放行） |
//
// `profile` 不参与：dev 已由 `vite-plugin-vue-devtools` 提供整套 DevTools，
// 本包在运行时直接返回（见 `runtime.ts` 的 `import.meta.env.DEV`），不必再按档位剪装配。
import type { Context } from "@deepseek-ai/cordis";
import { HOST_CONFIG } from "@zjarlin/config-center/shared";
import { ConfigurationCenterCompiletimePlugin } from "@zjarlin/config-center/di";
import {
  ActivateWith,
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest,
} from "@zjarlin/cordis-ext/frontend";
import { DEVTOOLS_ACTIVATION } from "./activation.ts";
import { getSessionState } from "@zjarlin/ui-ports/host/auth";
import type { EditorLink } from "@zjarlin/element-picker/browser";

interface ShellConfigLike {
  appConfig?: Record<string, unknown>;
}

/**
 * 拾取卡片上「在 VS Code 打开」的工程路径。
 *
 * 形状由 element-picker 定义，本包不复制字段表。语义：**永远是当前这台电脑的 VS Code**，
 * 只是工程根可以指向两份副本之一（本地 / Remote-SSH）。线上产物跑在服务器上，
 * 浏览器拿不到文件系统，只能把工程根交给编辑器协议；`root` 是编辑器那一侧的根，
 * 与 CI 构建目录无关，所以两条都要写。
 */
export type DevToolsEditorLink = EditorLink;

/**
 * 页内 Vue DevTools + 元素拾取。
 *
 * **必须是 `before-app`**：Vue 的 renderer 在 `createApp()` 时就 `setDevtoolsHook()`，
 * 钩子缺席 3 秒后事件即被丢弃 —— 迟到的钩子再也拿不到 `app:init` 与组件树。
 * `dependsOn` 配置中心，保证注解求值时读到的是后端下发的那份 `appConfig`。
 */
@Single(CompiletimePlugin)
@ActivateWith(DEVTOOLS_ACTIVATION)
export class DevToolsCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: "排查工具",
    description: "按权限安装页内 DevTools 与元素拾取。",
    category: "developer",
  };

  override readonly phase = "before-app" as const;
  override readonly dependsOn = [ConfigurationCenterCompiletimePlugin];

  override async apply(root: Context): Promise<void> {
    // 权限未通过时连 chunk 都不下载：6.5 MB 客户端 + 约 50 KB 运行期依赖不进主包。
    const runtime = await import("./runtime.ts");
    if (!(await runtime.installDevTools({ editorLink: devtoolsEditorLink(root) }))) return;
    root.provide("std:devtools", {
      open: () => runtime.openDevToolsPanel(),
      close: () => runtime.closeDevToolsPanel(),
      installed: () => runtime.isDevToolsInstalled(),
      visible: () => runtime.isDevToolsBarVisible(),
    });
  }
}

/** 读配置中心里的 `devtools` 段；未绑定时按空对象处理。 */
const devtoolsConfig = (root: Context): Record<string, unknown> => {
  const config = root.di.get(HOST_CONFIG, { optional: true }) as
    | ShellConfigLike
    | undefined;
  const devtools = config?.appConfig?.devtools;
  return devtools && typeof devtools === "object"
    ? (devtools as Record<string, unknown>)
    : {};
};

/**
 * 「在 VS Code 打开」的工程路径；未配置（或配置不完整）时返回 undefined。
 *
 * 保持顺序：第一项是点组件链时的默认路径。缺 `base`/`root` 的条目直接丢掉，
 * 宁可不给按钮，也不给一个点了报错的入口。
 */
export const devtoolsEditorLink = (
  root: Context,
): DevToolsEditorLink | DevToolsEditorLink[] | undefined => {
  const configured = devtoolsConfig(root).editorLink as
    | DevToolsEditorLink
    | DevToolsEditorLink[]
    | undefined;
  if (!configured) return undefined;
  const list = (Array.isArray(configured) ? configured : [configured]).filter(
    (link): link is DevToolsEditorLink => Boolean(link?.base && link?.root),
  );
  if (!list.length) return undefined;
  return Array.isArray(configured) ? list : list[0];
};

/** 当前会话角色；设置页据此判断入口是否可见（与注解同源，只有一份判定）。 */
export const devtoolsSessionRoles = (): readonly string[] =>
  getSessionState().roles ?? [];
