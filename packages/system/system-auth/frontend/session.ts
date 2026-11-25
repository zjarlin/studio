import { appConfig } from '@studio/common/infra/config-center/frontend/active'
import { ref, shallowRef } from 'vue'
import { sameSessionIdentity, sessionIsActive, sessionWithTenant } from '../shared/session.mjs'
export { safeRedirect } from '../shared/session.mjs'

export interface SessionState {
    mode?: 'demo' | 'api'
    signedOut?: boolean
    userId?: number
    accessToken?: string
    refreshToken?: string
    tenantId?: string | number
    /**
     * 被访问租户：跨租户访问时与 `tenantId` 不同（仅超管，后端 `Security.kt` 校验权限）。
     * 单租户部署恒等于 `tenantId`，可以不写。
     */
    visitTenantId?: string | number
    permissions?: string[]
    roles?: string[]
}

export const sessionStorageKey = (): string => `${appConfig.appId}:session`

const readSession = (): SessionState => {
    try {
        const value: unknown = JSON.parse(localStorage.getItem(sessionStorageKey()) || '{}')
        return value && typeof value === 'object' && !Array.isArray(value)
            ? (value as SessionState)
            : {}
    } catch (error) {
        console.warn('无法读取登录会话。', error)
        return { signedOut: true }
    }
}

// 会话必须是**首次访问时**才从 localStorage 水合，不能在模块求值期读：
// 本模块被 import 时宿主还没绑定 `HOST_CONFIG`，`appConfig` 仍是包内默认值
// （`appId === 'application'`），那时读出来的是别的命名空间，刷新后表现为「全员掉登录」。
// 水合过的 appId 一并记下：万一首次访问发生在注入之前，注入后的第一次访问会重新水合。
let hydratedAppId: string | undefined
const session = shallowRef<SessionState>({})
const ensureSession = (): void => {
    if (hydratedAppId === appConfig.appId) return
    hydratedAppId = appConfig.appId
    session.value = readSession()
}

export const sessionRevision = ref(0)
export const getSessionState = (): SessionState => {
    ensureSession()
    return session.value
}
export const hasSession = (): boolean =>
    sessionIsActive(String(appConfig.dataMode ?? ''), getSessionState())
export const getAccessToken = (): string => getSessionState().accessToken ?? ''
export const getRefreshToken = (): string => getSessionState().refreshToken ?? ''
export const getTenantId = (): string => String(getSessionState().tenantId ?? '')
/** 被访问租户：没写过 `visitTenantId` 时就是会话租户（`TenantSelect` 只在跨租户时写入）。 */
export const getVisitTenantId = (): string =>
    String(getSessionState().visitTenantId ?? getSessionState().tenantId ?? '')

/**
 * 切换被访问租户。与登录租户相同则不写 `visitTenantId`（缺省即等于登录租户），
 * 避免同义值被当成一次身份切换。
 */
export const setVisitTenantId = (id: string | number): void => {
    ensureSession()
    const value = String(id)
    if (!value || value === getTenantId()) {
        if (session.value.visitTenantId === undefined) return
        // 用 delete 而不是解构丢弃：解构会引入一个仅仅为了排除字段的临时变量（lint 会判未使用），
        // 且 `SessionState` 上没有 `visitTenantId` 时 delete 依然合法。
        const rest: SessionState = { ...session.value }
        delete rest.visitTenantId
        writeSession(rest)
        return
    }
    if (String(session.value.visitTenantId ?? '') === value) return
    writeSession({ ...session.value, visitTenantId: value })
}

const writeSession = (value: SessionState): void => {
    // 先持久化再发布状态；存储失败必须让调用方知晓，避免刷新后意外恢复会话。
    localStorage.setItem(sessionStorageKey(), JSON.stringify(value))
    session.value = value
    hydratedAppId = appConfig.appId
    sessionRevision.value += 1
}

export const saveApiSession = (value: SessionState): void => {
    writeSession({ ...value, mode: 'api', signedOut: false })
}

/**
 * 补齐会话租户：服务端登录响应只返回令牌，租户归属以身份接口的 `user.tenantId` 为准。
 *
 * 与令牌续期一样**不递增 sessionRevision**：登录过程中修订号一旦变化，
 * 进行中的资料请求会被自己的 `revision !== sessionRevision.value` 判成身份切换而丢弃。
 * 缺失时租户头不会下发，租户切换器首帧只能显示占位符。
 */
export const updateSessionTenant = (tenantId: string | number): void => {
    ensureSession()
    const next = sessionWithTenant(session.value, tenantId)
    if (!next) return
    localStorage.setItem(sessionStorageKey(), JSON.stringify(next))
    session.value = next
    hydratedAppId = appConfig.appId
}

export const updateSessionPermissions = (permissions: string[], roles: string[]): void => {
    ensureSession()
    if (
        JSON.stringify(session.value.permissions ?? []) === JSON.stringify(permissions) &&
        JSON.stringify(session.value.roles ?? []) === JSON.stringify(roles)
    ) {
        return
    }
    const value = { ...session.value, permissions, roles }
    localStorage.setItem(sessionStorageKey(), JSON.stringify(value))
    session.value = value
    hydratedAppId = appConfig.appId
}

// 刷新成功后只替换令牌字段，保留权限、角色与租户身份，避免页头身份闪空。
// 这里不递增 sessionRevision：令牌续期不是身份切换，进行中的资料请求不应被判为会话变更。
export const updateSessionTokens = (accessToken: string, refreshToken?: string): void => {
    ensureSession()
    const value = {
        ...session.value,
        accessToken,
        refreshToken: refreshToken ?? session.value.refreshToken
    }
    localStorage.setItem(sessionStorageKey(), JSON.stringify(value))
    session.value = value
    hydratedAppId = appConfig.appId
}

export const invalidateSession = (): void => {
    try {
        writeSession({ signedOut: true })
    } catch (error) {
        session.value = { signedOut: true }
        hydratedAppId = appConfig.appId
        sessionRevision.value += 1
        throw error
    }
}

const syncStoredSession = (): void => {
    const next = readSession()
    const identityChanged = hydratedAppId === appConfig.appId && !sameSessionIdentity(session.value, next)
    session.value = next
    hydratedAppId = appConfig.appId
    if (identityChanged) sessionRevision.value += 1
}

export function observeSession(target: Window): () => void {
    const changed = (event: StorageEvent): void => {
        if (event.key === null || event.key === sessionStorageKey()) syncStoredSession()
    }
    target.addEventListener('storage', changed)
    // 首次偏好请求期间其他标签页可能已切换身份。
    syncStoredSession()
    return () => target.removeEventListener('storage', changed)
}
