import { defineAsyncComponent } from 'vue'
import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import { createVueEffectPlugin } from '@zjarlin/cordis-ext/frontend/vue-app'

export default createPluginMarketRegistration({
  id: 'host/runtime-crud',
  name: '运行时数据页',
  description: '注册 Avue 元数据数据页能力。',
  category: 'developer',
  publisher: '平台运行时',
  builtIn: true,
  plugin: createVueEffectPlugin('host/runtime-crud', ({ app }) => {
    if (app.component('avue-crud') || app.component('AvueCrud')) {
      return
    }
    // 模板使用 kebab-case。先登记 PascalCase 的加载入口，Avue 安装时会登记自己的原名。
    app.component('AvueCrud', defineAsyncComponent(async () => {
      const { installRuntimeCrud } = await import('./install.ts')
      installRuntimeCrud(app)
      const crud = app.component('avue-crud')
      if (!crud) {
        throw new Error('Avue 未注册 CRUD 组件')
      }
      return crud
    }))
  }),
})
