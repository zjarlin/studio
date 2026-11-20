/**
 * 菜单目录安装的准入判定。
 *
 * 单独一个文件而不是塞进 `route.ts`：REST 与 tRPC 两条入口都要这道判定，
 * 而「只有平台管理员可以安装菜单声明」这条文案是**用户可见的契约**
 * （前端把它弹成红条）。两处各写一遍，改文案时必然漏一处，
 * 于是同一次操作经两条入口会给出两句不同的话。
 *
 * 判据是**角色**而不是权限码：Kotlin `SystemMenuController` 读的是
 * `principal.roles.contains(SUPER_ADMIN_ROLE)`。角色来自令牌载荷，
 * 权限码来自库里算出的菜单集合 —— 后者正是这次同步要写的东西，
 * 用它做门槛会形成「没有菜单就装不了菜单」的死锁。
 */

import { platformError, type CallContext, type LoginPrincipal } from '@zjarlin/platform-http/shared'

/** 平台管理员角色码；与 `UserConstants.SUPER_ADMIN_ROLE` 逐字一致。 */
export const SUPER_ADMIN_ROLE = 'super_admin'

/**
 * 要求本次调用者是平台管理员。
 *
 * 抛 `authorization`（403）而不是 `authentication`（401）：已登录但不是管理员
 * 与未登录是两件事，前端对 401 的处理是清会话跳登录，对 403 才是提示无权限。
 *
 * 401 的文案用平台默认的 `未登录`，**不是**旧协议那句 `未登录或令牌已失效`：
 * 本函数同时被 tRPC router 调用，而 tRPC 没有 JVM 对应物、所有入口共用
 * `platform-http` 的默认文案。旧协议的文案差异由适配器网关统一给
 * （它在调用本函数之前就把匿名请求挡掉了），所以 REST 上永远看不到这一支。
 * 若在这里改用旧文案，tRPC 内部就会同时出现两种 401 说法。
 */
export function requireCatalogInstaller(context: CallContext): LoginPrincipal {
  const principal = context.principal
  if (principal === undefined || principal === null) {
    throw platformError('authentication')
  }
  if (!principal.roles.includes(SUPER_ADMIN_ROLE)) {
    throw platformError('authorization', '只有平台管理员可以安装菜单声明')
  }
  return principal
}
