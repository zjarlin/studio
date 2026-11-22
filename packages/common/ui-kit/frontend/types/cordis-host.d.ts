import type { I18n } from 'vue-i18n'
import type { Router } from 'vue-router'
import type { RequestClient } from '../../shared/http.ts'
import type { HostMessagePort } from '../../shared/message.ts'
import type { HostStoragePort } from '../../shared/storage.ts'
import type { HostViewportPort } from '../../shared/viewport.ts'
import type { IconRendererPort } from '../../shared/icon-renderer.ts'
import type {} from '@zjarlin/config-center/application'
import type {} from '@zjarlin/system-auth/di'
import type {} from '@zjarlin/system-permission/cordis-plugin'

/**
 * 宿主端口在 Cordis 上的投影形状。
 *
 * 唯一注册表是 Inversify 容器：`root.di.bindInstance(HOST_X, port)` 会把端口对象按
 * `Symbol.keyFor(token)`（即 `host:xxx`）投影到 `ctx.get()`。投影默认是 `{ value: port }`，
 * 需要原样暴露的绑定显式传 `cordisValue: (value) => value`（如 i18n / router / request /
 * permission / configuration），因此下面两种写法都要能通过类型检查。
 *
 * 历史业务插件长期写 `ctx.get('host:xxx')!.value`，这条声明就是那份兼容读法的形状来源；
 * 新代码读端口时优先用 `resolveService<HostXxxPort>(HOST_X)`，不要新增第三种读法。
 */
declare module '@deepseek-ai/cordis' {
  interface Context {
    /** i18n：投影成端口对象本身（`value` 是 vue-i18n 实例）。 */
    'host:i18n': { readonly value: I18n; registerMessages(messages: Record<string, string>): void }
    hostI18n: { readonly value: I18n; registerMessages(messages: Record<string, string>): void }
    /** 路由：投影成端口对象本身。 */
    'host:router': { readonly value: Router }
    hostRouter: { readonly value: Router }
    /** 请求：投影成端口对象本身（`value` 是 RequestClient）。 */
    'host:request': { readonly value: RequestClient }
    hostRequest: { readonly value: RequestClient }
    /** 缓存、视口和图标均使用容器的默认投影。 */
    'host:storage': { readonly value: HostStoragePort }
    'host:viewport': { readonly value: HostViewportPort }
    'host:icon-renderer': { readonly value: IconRendererPort }
    /** 消息端口宿主可选注入；未绑定时 ui-kit 直接落到 Element Plus。 */
    'host:message': { readonly value: HostMessagePort }
  }
}
