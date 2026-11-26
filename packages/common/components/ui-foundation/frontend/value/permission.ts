/**
 * 权限 / 角色的**判定规则**（纯函数，零运行时依赖）。
 *
 * 这里只回答「给定一串已授予的值，某一组要求是否放行」，不知道会话从哪来、
 * 也不知道演示模式怎么判 —— 那两个问题分别属于 `@zjarlin/system-auth`（会话）
 * 与调用方（演示开关）。
 *
 * 放在 `ui-foundation` 而不是 `system-permission` 的原因：判定规则同时被
 * **两个不同层的包**使用 —— `system-permission` 的插件（把它绑成 `HOST_PERMISSION`）
 * 与 `system-auth`（用会话构造判定）。若规则留在 `system-permission`，
 * `system-auth → system-permission` 会与既有的 `system-permission → system-auth`
 * 构成包级环。规则本身是纯值级谓词，下沉到 `common` 是无环的唯一落点。
 */

export type PermissionCheck = (values: string[]) => boolean

export interface PermissionSnapshot {
  readonly permissions?: readonly string[]
  readonly roles?: readonly string[]
}

export interface PermissionChecks {
  checkPermi: PermissionCheck
  checkRole: PermissionCheck
}

/** `*:*:*` 与 `super_admin` 是通配：会话里出现它们时所有检查都放行。 */
const matches = (granted: readonly string[] | undefined, required: string[], wildcard: string): boolean =>
  Array.isArray(granted) &&
  (granted.includes(wildcard) || required.some((value) => granted.includes(value)))

/**
 * 由「读快照」与「是否演示模式」构造一对判定函数。
 *
 * `demo()` 为真时整体放行（演示数据没有真实令牌与角色）。同一份策略既可用于真实会话，
 * 也可用于无令牌的图元沙箱。
 */
export function createPermissionChecks(
  read: () => PermissionSnapshot,
  demo: () => boolean
): PermissionChecks {
  return {
    checkPermi: (values: string[]) => demo() || matches(read().permissions, values, '*:*:*'),
    checkRole: (values: string[]) => demo() || matches(read().roles, values, 'super_admin')
  }
}
