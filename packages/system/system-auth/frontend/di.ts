import type { Context } from '@deepseek-ai/cordis'
import { CompiletimePlugin, Single } from '@zjarlin/cordis-ext/frontend'
import { ConfigurationCenterCompiletimePlugin } from '@zjarlin/config-center/di'
import { configureHostAuth } from './host/auth.ts'
import {
  getAccessToken,
  getSessionState,
  getTenantId,
  getVisitTenantId,
  sessionRevision,
  observeSession,
  getRefreshToken,
  hasSession,
  setVisitTenantId
} from './session.ts'

const auth = {
  getAccessToken,
  getTenantId,
  getVisitTenantId,
  sessionRevision,
  getSessionState() {
    const { userId, roles, permissions } = getSessionState()
    return { userId, roles, permissions }
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    'host:auth': { readonly value: typeof auth }
    hostAuth: { readonly value: typeof auth }
  }
}

@Single(CompiletimePlugin)
export class BrowserAuthPlugin extends CompiletimePlugin {
  override readonly phase = 'before-app' as const
  override readonly dependsOn = [ConfigurationCenterCompiletimePlugin]

  override apply(root: Context): void {
    root.provide('host:auth', { value: auth })
    root.effect(() => configureHostAuth({ ...auth, getRefreshToken, setVisitTenantId, hasSession }))
    root.effect(() => observeSession(window))
  }
}
