import type { Token } from '@zjarlin/cordis-ext/resolver'

export const HOST_PERMISSION: Token<HostPermissionPort> = Symbol.for('host:permission')

type PermissionCheck = (values: string[]) => boolean

export interface HostPermissionPort {
  checkPermi: PermissionCheck
  checkRole: PermissionCheck
}

export interface PermissionSnapshot {
  readonly permissions?: readonly string[]
  readonly roles?: readonly string[]
}

/** 仅消费权限快照；同一策略可用于真实会话或无令牌的图元沙箱。 */
export function createPermissionChecks(read: () => PermissionSnapshot, demo: () => boolean) {
  function matches(granted: readonly string[] | undefined, required: string[], wildcard: string) {
    return (
      Array.isArray(granted) &&
      (granted.includes(wildcard) || required.some((value) => granted.includes(value)))
    )
  }
  return {
    checkPermi: (values: string[]) => demo() || matches(read().permissions, values, '*:*:*'),
    checkRole: (values: string[]) => demo() || matches(read().roles, values, 'super_admin')
  }
}
