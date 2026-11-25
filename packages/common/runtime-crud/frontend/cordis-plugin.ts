import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import { createVueEffectPlugin } from '@zjarlin/cordis-ext/frontend/vue-app'
import { installRuntimeCrud } from './install.ts'

export default createPluginMarketRegistration({
  id: 'host/runtime-crud',
  name: '运行时数据页',
  description: '注册 Avue 元数据数据页能力。',
  category: 'developer',
  publisher: '平台运行时',
  builtIn: true,
  plugin: createVueEffectPlugin('host/runtime-crud', (runtime) => installRuntimeCrud(runtime.app)),
})
