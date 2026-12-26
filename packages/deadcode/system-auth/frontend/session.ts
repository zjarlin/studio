import { appConfig } from '@zjarlin/config-center/active'
import { ref, shallowRef } from 'vue'
import {
    MAX_TIMEOUT_MS,
    sameSessionIdentity,
    sessionExpiry,
    sessionExpiryDelay,
    sessionIsActive,
    sessionTenantDrifted,
    sessionWithTenant,
    tokenExpiry,
    tokenTenantId
} from '../shared/session.mjs'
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
    /**
     * 访问令牌的到期时刻（epoch 毫秒），登录/续期时由后端 `expiresTime` 写入。
     *
     * 有了它，前端不依赖「下一次请求撞 401」也能知道会话什么时候失效：
     * 路由守卫与到期看门狗读的是同一个值（见 `sessionIsActive` / `scheduleSessionExpiry`）。
     * 缺省（本次改动之前留下、或非 JWT 的替身令牌）时回落到解令牌里的 `exp`。
     */
    expiresAt?: string | number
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

/**
 * 「存储里躺着可用的令牌字符串」——**不看是否过期**。
 *
 * 与 `hasSession()` 的差别只有一条，但它是必需的：到期看门狗要处置的恰恰是
 * 「令牌在、但已经过期」这种状态，而 `hasSession()` 对它回 false。
 * 若看门狗也用它作闸门，会得出「没有会话 → 什么都不用做」的结论，
 * 于是死令牌永远留在存储里（2026-11-30 实测：两枚令牌都过期时页面回到登录页，
 * 但 `signedOut` 没被写，浏览器后退又带着它去撞 401）。
 */
const hasStoredCredential = (): boolean => {
    const token = getSessionState().accessToken
    return typeof token === 'string' && token.trim().length > 0 && getSessionState().mode !== 'demo'
}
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
    // 到期时刻与登录租户都以**令牌本身**为准补齐：登录响应里的 `expiresTime` 只是
    // 便捷通道，缺了它也会从 `exp` 算出来。租户缺失时（旧后端不回 tenantId）不写，
    // 由身份接口的 `user.tenantId` 补齐 —— 两条入口不能各写一份取值规则。
    const normalized: SessionState = { ...value, mode: 'api', signedOut: false }
    const expiry = expiresAtOf(value)
    if (expiry !== null) normalized.expiresAt = expiry
    const tenant = value.tenantId ?? tokenTenantId(value.accessToken) ?? undefined
    if (tenant !== undefined && tenant !== null && String(tenant).trim() !== '') {
        normalized.tenantId = String(tenant).trim()
    }
    writeSession(normalized)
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
//
// ## 为什么续期**不**把令牌里的 `tenantId` 写回会话（2026-11-30 实测的回归）
//
// 曾经这么做，理由是「令牌是服务端按库里当前值签发的，所以它权威」。实测反例：
// 让刷新接口按**旧租户**签发（模拟「库里还没修好」），旧写法会把会话租户覆盖成 1，
// 与令牌对齐 —— 于是 `sessionTenantDrifted` 判不出分叉，请求一路 200，只是查的是
// **租户 1 的空数据**。用户看到的是「登录正常、页面全空」，比报错更难诊断。
//
// 现在的分工：
// - **会话租户**只由身份接口（`get-permission-info` 的 `user.tenantId`）写，那是库里的真值；
// - **令牌租户**只从令牌里读；两者不等就是分叉，由传输层续期一次再判，仍不等就清会话。
//
// 也就是说，续期只负责「换一枚更新的令牌」，对齐与否交给**同一个判据**去说，
// 不在写入路径上偷偷抹掉证据。
export const updateSessionTokens = (accessToken: string, refreshToken?: string): void => {
    ensureSession()
    const value: SessionState = {
        ...session.value,
        accessToken,
        refreshToken: refreshToken ?? session.value.refreshToken
    }
    const expiry = tokenExpiry(accessToken)
    if (expiry !== null) value.expiresAt = expiry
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

/**
 * 会话的到期时刻（epoch 毫秒）；存储的 `expiresAt` 优先，其次解令牌的 `exp`。
 *
 * 与 `shared/session.mjs` 的 `sessionExpiry()` 分工：那一份给纯判据（守卫、单测），
 * 这一份只给「写会话时该落哪个值」，于是取值规则仍然只有一处。
 */
function expiresAtOf(session: SessionState): number | null {
    const stored = session.expiresAt
    const number = typeof stored === 'number' ? stored : Number(stored)
    if (stored !== undefined && stored !== null && stored !== '' && Number.isFinite(number) && number > 0) {
        return number
    }
    return tokenExpiry(session.accessToken ?? '')
}

/**
 * 「到期就回登录页」的定时器。
 *
 * 判据层（`sessionIsActive`）已经会判过期，但那要**有人去问** —— 路由守卫只在导航时问，
 * `App.vue` 只在 `sessionRevision` 变化时问。用户停在一个不请求的页面上时两者都不动，
 * 会话过了期也没人把人送回登录页（2026-11-30 实测：静止页面一直停在旧壳里）。
 *
 * 这里补上「到点主动清会话」这一半：`invalidateSession()` 会写 `signedOut` 并递增
 * `sessionRevision`，`App.vue` 的监听随即 `replace('/login')` —— 与 401 走同一条出口，
 * 不新增第二套跳转逻辑。
 *
 * 两种情况要重排而不是直接清：
 * - 到期时刻超过 `setTimeout` 上限（30 天令牌很接近它），先睡一段再看；
 * - 醒来发现会话已经被续期（或系统时钟被回拨），按新的到期时刻重排。
 *
 * `sessionExpiryDelay()` 回 null 表示无从得知（非 JWT 的替身令牌），此时不排定时器 ——
 * 那种会话只能靠 401 兜底，凭空判过期会把嵌入方挡在门外。
 *
 * ## 为什么「装载即已过期」也要在这里清（2026-11-30 实测的漏洞）
 *
 * 浏览器带着**早已过期**的令牌冷启动时，路由守卫确实会把人送到 `/login`
 * （`hasSession()` 为 false），但**没有人写 `signedOut`**：守卫只是「重定向」，
 * `invalidateSession()` 只在 401 / 到期定时器触发时才被调用。于是存储里那枚死令牌
 * 一直躺着 —— 用户回到 `/login` 后按浏览器后退、或在别的标签页打开，仍会带着它去
 * 撞 401；下一轮改动（比如把过期判据收紧成更短的窗口）还会被这枚陈旧令牌误导。
 *
 * 所以「排定时器」这一步遇到 `delay <= 0` 时不再只 `setTimeout(…, 0)`，而是当场清：
 * 这与定时器到点的处置**完全同一条**，不是新增第二套逻辑。
 */
let expiryTimer: ReturnType<typeof setTimeout> | undefined

const armExpiryTimer = (): void => {
    if (typeof window === 'undefined') return
    if (expiryTimer !== undefined) {
        clearTimeout(expiryTimer)
        expiryTimer = undefined
    }
    // 闸门用 `hasStoredCredential()` 而不是 `hasSession()`：过期令牌正需要在这里被清掉，
    // 而 `hasSession()` 对过期会话已经回 false，用它当闸门等于把这条路径关死。
    if (!hasStoredCredential()) return
    const delay = sessionExpiryDelay(getSessionState())
    if (delay === null) return
    if (delay <= 0) {
        // 装载时就已经过期：没有「等一会儿」的必要，直接走与到点相同的出口。
        invalidateSession()
        return
    }
    if (delay > MAX_TIMEOUT_MS) {
        expiryTimer = setTimeout(armExpiryTimer, MAX_TIMEOUT_MS)
        return
    }
    expiryTimer = setTimeout(() => {
        expiryTimer = undefined
        if (!hasSession()) return
        const remaining = sessionExpiryDelay(getSessionState())
        if (remaining !== null && remaining > 0) {
            armExpiryTimer()
            return
        }
        invalidateSession()
    }, delay)
}

/** 会话（或它的到期时刻）变化后重排定时器；宿主插件在 effect 的清理里调 {@link cancelSessionExpiry}。 */
export const scheduleSessionExpiry = (): void => {
    armExpiryTimer()
}

export const cancelSessionExpiry = (): void => {
    if (expiryTimer !== undefined) {
        clearTimeout(expiryTimer)
        expiryTimer = undefined
    }
}

/**
 * 当前会话的到期时刻（epoch 毫秒）。读的是 `session` 这个 `shallowRef`，
 * 所以**在组件/插件里 `watch` 它会随登录、续期、跨标签同步一起重新求值** ——
 * 到期定时器就是靠它重排的（见 `di.ts` 的 `BrowserAuthPlugin`）。
 */
export const getSessionExpiry = (): number | null => sessionExpiry(getSessionState())

/** 当前会话是否「存在但服务端租户与令牌租户已分叉」（见 `sessionTenantDrifted`）。 */
export const hasTenantDrift = (): boolean => sessionTenantDrifted(getSessionState())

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
