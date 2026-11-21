import type { I18n } from 'vue-i18n'
import type { Router } from 'vue-router'
import type { RequestClient } from '../../shared/http.ts'
import type {} from '@zjarlin/config-center/application'
import type {} from '@zjarlin/system-auth/di'

declare module '@deepseek-ai/cordis' {
  interface Context {
    'host:i18n': { readonly value: I18n; registerMessages(messages: Record<string, string>): void }
    hostI18n: { readonly value: I18n; registerMessages(messages: Record<string, string>): void }
    'host:router': { readonly value: Router }
    hostRouter: { readonly value: Router }
    'host:request': { readonly value: RequestClient }
    hostRequest: { readonly value: RequestClient }
  }
}
