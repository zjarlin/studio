import type { ActivationSpec } from "@zjarlin/cordis-ext/frontend";

/**
 * 本包的激活声明——**唯一一份**。
 *
 * 两个消费方：`./di.ts` 把它挂到插件类上（决定装不装），`./visibility.ts` 把同一份
 * spec 喂给同一个求值器（决定设置页是否显示这一段）。所以「插件装了但设置里没入口」
 * 与「设置里有入口但钩子没装」这两类不一致都不可能发生。
 *
 * 三条条件对应 Spring 的三种注解，全部是**声明**，没有手写判断函数：
 *
 * - `devtools.enabled`：`@ConditionalOnProperty`。显式写成 `false` 才关；
 *   配置里没有这一项时按 `matchIfMissing` 放行（由角色继续把关）。
 * - `devtools.roles`：`@ConditionalOnExpression`。默认仅 `super_admin`，
 *   管理员可以用运行期配置改，不必重新发版。
 * - `requiresSession`：没有登录会话就不装。演示模式按平台惯例整体放行——
 *   演示数据没有真实令牌，硬拦会让本地排查完全不可用。
 */
export const DEVTOOLS_ACTIVATION: ActivationSpec = Object.freeze({
  properties: [{ name: "devtools.enabled", matchIfMissing: true }],
  rolesFromConfig: "devtools.roles",
  defaultRoles: ["super_admin"],
  requiresSession: true,
});
