import type { Plugin as CordisPlugin } from '@deepseek-ai/cordis'
import type { I18n } from 'vue-i18n'
import type { Router } from 'vue-router'
import type { RequestClient } from '../http/types.ts'
import type { SystemServices } from '../system-services/services.ts'
import type { ConfigurationCenterService, ShellConfiguration } from '../config/application.ts'

/** 宿主向构建期与运行期功能插件公开的最小 Cordis 服务契约。 */
interface CordisHostAuth {
  getAccessToken(): string | undefined
  getTenantId(): string | number | undefined
  getVisitTenantId(): string | number | undefined
  getSessionState(): { userId?: string | number }
  sessionRevision: { readonly value: number }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    'host:i18n': { readonly value: I18n; registerMessages(messages: Record<string, string>): void }
    hostI18n: { readonly value: I18n; registerMessages(messages: Record<string, string>): void }
    'host:router': { readonly value: Router }
    hostRouter: { readonly value: Router }
    'host:request': { readonly value: RequestClient }
    hostRequest: { readonly value: RequestClient }
    'host:auth': { readonly value: CordisHostAuth }
    hostAuth: { readonly value: CordisHostAuth }
    'host:system-services': { readonly value: SystemServices }
    hostSystemServices: { readonly value: SystemServices }
    'host:layout-plugins': { readonly value: readonly CordisPlugin[] }
    hostLayoutPlugins: { readonly value: readonly CordisPlugin[] }
    'host:configuration': ConfigurationCenterService<ShellConfiguration>
    hostConfiguration: ConfigurationCenterService<ShellConfiguration>
  }
}
