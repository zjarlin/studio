import { defineAsyncComponent } from 'vue'
import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import { createVueEffectPlugin } from '@zjarlin/cordis-ext/frontend/vue-app'

export default createPluginMarketRegistration({
  id: 'host/runtime-crud',
  name: '运行时数据页',
  description: '注册运行时元数据数据页能力。',
  category: 'developer',
  publisher: '平台运行时',
  builtIn: true,
  plugin: createVueEffectPlugin('host/runtime-crud', ({ app }) => {
    if (app.component('RuntimeCrud') !== undefined) {
      return
    }
    // 懒加载：菜单没打开运行期页时，不替宿主加载整份 CRUD 视图。
    app.component('RuntimeCrud', defineAsyncComponent(() => import('./RuntimeCrud.vue')))
  }),
})
