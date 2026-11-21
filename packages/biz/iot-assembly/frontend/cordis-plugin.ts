import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import { installAssemblyPanels } from './views/iot/assembly/public.ts'
import { flattenMessages } from '@ui-kit/locales/flatten.mjs'
import {
  assemblyMessagesZhCN,
  modelMessagesZhCN,
  setupMessagesZhCN,
} from './views/iot/assembly/public.ts'
import { zhCN as iotIngestionMessages } from './views/iot/ingestion/messages.ts'

export default createPluginMarketRegistration({
  id: 'iot/assembly-panels',
  name: '物联详情面板',
  description: '注册产品和设备详情扩展面板。',
  category: 'business',
  publisher: '物联装配',
  builtIn: true,
  plugin: {
    name: 'iot/assembly-panels',
    inject: ['host:i18n'],
    apply(ctx) {
      const i18n = ctx.get('host:i18n')
      i18n.registerMessages(flattenMessages(assemblyMessagesZhCN, 'iotAssembly'))
      i18n.registerMessages(flattenMessages(modelMessagesZhCN, 'iotModels'))
      i18n.registerMessages(flattenMessages(setupMessagesZhCN, 'iotSetup'))
      i18n.registerMessages(flattenMessages(iotIngestionMessages, 'iotIngestion'))
      ctx.effect(() => installAssemblyPanels(), 'iot.assembly-panels')
    },
  },
})
