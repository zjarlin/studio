import type { Context } from '@deepseek-ai/cordis'
import { CompiletimePlugin, Single, type CompiletimePluginManifest } from '@zjarlin/cordis-ext/frontend'
import { ConfigurationCenterCompiletimePlugin } from '@zjarlin/config-center/di'
import { HOST_AUTH, type HostAuthPort } from '../shared/session.mjs'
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

@Single(CompiletimePlugin)
class BrowserAuthPortPlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    id: 'host/auth-port',
    name: '会话端口',
    description: '把浏览器会话与租户身份发布为宿主端口。',
    category: 'system',
    publisher: '内置平台'
  }

  override readonly phase = 'provide' as const

  override apply(root: Context): void {
    // 容器绑定即端口对象：Cordis 侧按 `ctx.get('host:auth').value` 取同一个，
    // 端口模块按 `resolveService(HOST_AUTH)` 取同一个。
    root.di.bindInstance(HOST_AUTH, auth)
  }
}

@Single(CompiletimePlugin)
export class BrowserAuthPlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    id: 'host/auth',
    name: '认证会话',
    description: '监听浏览器会话变化并刷新应用身份。',
    category: 'system',
    publisher: '内置平台'
  }

  override readonly phase = 'before-app' as const
  override readonly dependsOn = [ConfigurationCenterCompiletimePlugin]

  override apply(root: Context): void {
    root.effect(() => observeSession(window))
  }
}
