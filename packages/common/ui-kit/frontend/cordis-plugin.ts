import { createPluginMarketRegistration, createVueEffectPlugin } from '@zjarlin/plugin-market'
import { installPageComponents } from './page-components.ts'

export default createPluginMarketRegistration({
  id: 'host/page-components',
  name: '页面基础组件',
  description: '注册共享页面组件。',
  category: 'platform',
  publisher: '平台 UI',
  builtIn: true,
  plugin: createVueEffectPlugin('host/page-components', (runtime) => installPageComponents(runtime.app)),
})
