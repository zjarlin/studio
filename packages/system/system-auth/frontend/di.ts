import type { Context } from '@deepseek-ai/cordis'
import { ConfigurationCenterCompiletimePlugin } from '@studio/common/infra/config-center/frontend/di.ts'
import { CompiletimePlugin, Single, type CompiletimePluginManifest } from '@zjarlin/cordis-ext/frontend'
import { HOST_AUTH, type HostAuthPort } from '../shared/session.mjs'
import {
    getAccessToken,
    getRefreshToken,
    getSessionState,
    getTenantId,
    getVisitTenantId,
    hasSession,
    observeSession,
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

declare module '@deepseek-ai/cordis' {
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
    }
}
