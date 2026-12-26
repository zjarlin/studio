/** 只读会话权限快照；字段语义与宿主的 HostAuthPort 一致。 */
export interface PermissionSessionState {
    signedOut?: boolean
    roles?: readonly string[]
    permissions?: readonly string[]
}

/** 面向插件的宿主中性权限能力。 */
export interface HostPermissionService {
    can(code: string): boolean
    snapshot(): { permissions: readonly string[]; roles: readonly string[] }
}

/**
 * 把权限判定与会话快照适配成插件可消费的中性能力。
 * 权限码只在这里从真实会话读取，插件侧不再解析身份主体的私有字段。
 */
export function createHostPermissionService(
    checks: { checkPermi(values: string[]): boolean },
    readState: () => PermissionSessionState,
    isDemo: () => boolean
): HostPermissionService {
    return {
        can: (code: string) => checks.checkPermi([code]),
        snapshot: () => {
            const state = readState()
            if (state.signedOut) return { permissions: [], roles: [] }
            const roles = Array.isArray(state.roles) ? [...state.roles] : []
            const permissions = Array.isArray(state.permissions) ? [...state.permissions] : []
            const all = isDemo() || roles.includes('admin') || roles.includes('super_admin')
            return {
                roles,
                permissions: all && !permissions.includes('*:*:*')
                    ? ['*:*:*', ...permissions]
                    : permissions
            }
        }
    }
}
