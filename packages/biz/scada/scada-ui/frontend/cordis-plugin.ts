import { defineAsyncComponent } from 'vue'
import { createInjectedPluginMarketRegistration } from '@zjarlin/plugin-market'
import { createAssetViewStore, createCanvasModule } from './module.ts'

// 配置画布端口时只传组件入口，打开分类管理才需要物联页面实现。
const CategoryManager = defineAsyncComponent(() =>
  import('@iot-device/views/iot/assets/public').then((module) => module.CategoryManager)
)

export default createInjectedPluginMarketRegistration({
  id: 'scada/canvas',
  inject: ['host:configuration', 'host:request', 'host:auth'],
  manifest: (ctx) => ({
    id: 'scada/canvas',
    name: '组态画布',
    description: '提供画面编辑与运行所需的画布内核。',
    category: 'business',
    publisher: '组态装配',
    builtIn: true,
    plugin: {
      name: 'scada/canvas',
      apply() {
        // `inject` 保证这三个端口在 apply 之前就绪；但 `ctx.get(name)` 的返回类型是
        // `undefined | …`（服务可能未提供），所以要显式收一次。取不到就是装配错误，
        // 直接抛 —— 比在下面 `Cannot read properties of undefined` 好查得多。
        // `host:request` 只用来提前确认平台请求客户端已绑定；画布与宿主服务
        // 都通过容器注入 `EDEN_CLIENT`，不再经过模块级请求门面。
        const auth = ctx.get('host:auth')?.value
        const request = ctx.get('host:request')?.value
        const configuration = ctx.get('host:configuration')?.value
        if (!auth || !request || !configuration) {
          throw new Error('scada/canvas: host:auth / host:request / host:configuration 未绑定')
        }
        createCanvasModule({
          identity: () => ({
            tenantId: auth.getVisitTenantId() || auth.getTenantId(),
            userId: String(auth.getSessionState().userId ?? ''),
            accessToken: auth.getAccessToken(),
          }),
          identityRevision: auth.sessionRevision,
          apiBase: configuration.appConfig.apiBase,
          views: createAssetViewStore(request),
          workspace: { categoryManager: CategoryManager },
        })
      },
    },
  }),
})
