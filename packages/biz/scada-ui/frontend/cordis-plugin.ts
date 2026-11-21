import { createInjectedPluginMarketRegistration } from '@zjarlin/plugin-market'
import { createAssetViewStore, createCanvasModule } from './module.ts'
import { CategoryManager } from '@iot-device/views/iot/assets/public'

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
        const auth = ctx.get('host:auth').value
        createCanvasModule({
          request: ctx.get('host:request').value,
          identity: () => ({
            tenantId: auth.getVisitTenantId() || auth.getTenantId(),
            userId: String(auth.getSessionState().userId ?? ''),
            accessToken: auth.getAccessToken(),
          }),
          identityRevision: auth.sessionRevision,
          apiBase: ctx.get('host:configuration').value.appConfig.apiBase,
          views: createAssetViewStore(),
          workspace: { categoryManager: CategoryManager },
        })
      },
    },
  }),
})
