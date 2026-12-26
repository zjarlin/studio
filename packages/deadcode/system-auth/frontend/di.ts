import type { Context } from '@deepseek-ai/cordis'
import { watch } from 'vue'
import { ConfigurationCenterCompiletimePlugin } from '@zjarlin/config-center/di'
import { CompiletimePlugin, Single, registerActivationSource, type CompiletimePluginManifest } from '@zjarlin/cordis-ext/frontend'
import { appConfig } from '@zjarlin/config-center/host'
import { HOST_AUTH, type HostAuthPort } from '../shared/session.mjs'
// 账号端口 `host:account` 的实现也在这里登记：布局从 ui-ports 读取，不再直接 import 本包。
import './account/di.ts'
import {
    cancelSessionExpiry,
    getAccessToken,
    getSessionExpiry,
    getRefreshToken,
    getSessionState,
    getTenantId,
    getVisitTenantId,
    hasSession,
    observeSession,
    scheduleSessionExpiry,
    sessionRevision,
    setVisitTenantId
} from './session.ts'

const auth = {
    getAccessToken,
    getRefreshToken,
    hasSession,
    setVisitTenantId,
    getTenantId,
    getVisitTenantId,
    sessionRevision,
    getSessionState() {
        const { userId, roles, permissions } = getSessionState()
        return { userId, roles, permissions }
    }
} satisfies HostAuthPort

declare module '@deepseek-ai/cordis/lib/types/context' {
    interface Context {
        'host:auth': { readonly value: typeof auth }
        hostAuth: { readonly value: typeof auth }
    }
}

@Single(HOST_AUTH)
export class BrowserAuthBean {
    static readonly cordisValue = (value: BrowserAuthBean) => ({ value })

    constructor() {
        Object.assign(this, auth)
    }
}

@Single(CompiletimePlugin)
export class BrowserAuthPlugin extends CompiletimePlugin {
    readonly manifest: CompiletimePluginManifest = {
        name: '认证会话',
        description: '监听浏览器会话变化并刷新应用身份。',
        category: 'system'
    }

    override readonly phase = 'before-app' as const
    override readonly dependsOn = [ConfigurationCenterCompiletimePlugin]

    override apply(root: Context): void {
        root.effect(() => observeSession(window))
        // 到期定时器：**必须在会话变化时重排**，否则登录/续期后仍按上一次的到期时刻
        // 清会话（或干脆没有定时器 —— 改动前就是这个状态：静止页面过了期也不回登录页）。
        // `watch` 的 immediate 让「带着未过期会话刷新页面」也能立刻排上。
        // 这里用 `root.effect` 而不是模块级副作用：插件卸载（HMR / 测试）时定时器要一起清掉。
        root.effect(() => {
            // 同时盯「修订号」与「到期时刻」：续期（`updateSessionTokens`）刻意不递增
            // 修订号（那会被判成身份切换、打断进行中的资料请求），但它确实换了到期时刻。
            watch(
                [sessionRevision, getSessionExpiry],
                () => scheduleSessionExpiry(),
                { immediate: true }
            )
            return () => cancelSessionExpiry()
        })
    }
}

export { HostRequestCompiletimePlugin } from './request/di.ts'


// 插件激活条件依赖的会话与配置事实由本包提供，插件市场只读取求值结果。
registerActivationSource('system-auth/runtime', () => ({
  config: appConfig as unknown as Record<string, unknown>,
  roles: typeof localStorage === 'undefined' ? [] : (getSessionState().roles ?? []),
  demo: appConfig.dataMode === 'demo'
}))
