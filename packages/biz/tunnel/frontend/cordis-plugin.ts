import { SettingsTabContribution } from '@zjarlin/layout'
import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import type { RequestClient } from '@zjarlin/http'
import { TunnelService } from '../shared/service.ts'
import { HttpTunnelServiceImpl } from './api.ts'
import TunnelSettings from './components/tunnel-settings/TunnelSettings.vue'

/** 设置中心的「隧道门户」页签；字段清单与后端 schema 共用 `shared/settings.ts`。 */
class TunnelSettingsContribution extends SettingsTabContribution {
  readonly id = 'tunnel'
  readonly title = '隧道门户'
  readonly description = '查看隧道引擎的接通参数与健康状态。'
  override readonly order = -60
  readonly component = TunnelSettings
}

/**
 * 「隧道门户」在插件市场里的条目，同时是它前端服务的**唯一**安装点。
 *
 * 服务绑定写在这次安装的 Fiber 上（`ctx.di.bindInstance`），所以市场里卸载
 * 会连同 HTTP 实现一起解绑；`pages` 让侧栏入口与路由一起消失 —— 与
 * `@zjarlin/memory-ui` 同一条热插拔契约。
 *
 * `defaultEnabled: true` + `builtIn: false`：构建期就装上（用户不该先点一次安装），
 * 但市场里可以关。注意**后端 Controller 不受市场开关影响** —— 它随包装配，
 * 卸载只影响页面与服务绑定；这一点与随心记一致，因为 Controller 属于宿主装配层。
 */
export default createPluginMarketRegistration({
  id: 'tunnel/portal',
  name: '隧道门户',
  description: '查看 182 隧道登记表：别名 → 内网端口 → https 站点、可见性、证书与公网中继状态（只读）。',
  category: 'system',
  publisher: '隧道门户',
  defaultEnabled: true,
  pages: ['tunnel/index'],
  plugin: {
    name: 'tunnel/portal',
    inject: ['di', 'host:request'],
    apply(ctx) {
      const request = ctx.get('host:request')?.value as RequestClient | undefined
      if (request === undefined) {
        throw new Error('tunnel/portal: host:request 未绑定，无法创建 HTTP 实现')
      }
      ctx.di.bindInstance(TunnelService, new HttpTunnelServiceImpl(request))
      ctx.di.contribute(SettingsTabContribution, new TunnelSettingsContribution())
    }
  }
})
