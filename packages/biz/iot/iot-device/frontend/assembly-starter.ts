import { Single } from '@zjarlin/cordis-ext/frontend'
import { MarketPluginStarter, type PluginContext } from '@zjarlin/plugin-market/shared'
import { flattenMessages } from '@zjarlin/i18n/flatten'
import { installAssemblyPanels } from './views/iot/assembly/install.ts'
import { zhCN as assemblyMessagesZhCN } from './views/iot/assembly/shared/messages.ts'
import { zhCN as modelMessagesZhCN } from './views/iot/assembly/shared/modelMessages.ts'
import { zhCN as setupMessagesZhCN } from './views/iot/assembly/shared/setupMessages.ts'
import { zhCN as iotIngestionMessages } from './views/iot/ingestion/messages.ts'

/** 保留市场 ID，让设备工作台与详情面板继续独立启停。 */
@Single(MarketPluginStarter)
export class IotAssemblyStarter extends MarketPluginStarter {
  override readonly manifest = {
    id: 'iot/assembly-panels',
    name: '物联详情面板',
    description: '注册产品和设备详情扩展面板与组件库入口。',
    category: 'business',
    publisher: '物联装配',
    defaultEnabled: true,
  } as const

  override readonly inject = ['di', 'host:i18n']

  override apply(ctx: PluginContext): void {
    const i18n = ctx.get('host:i18n')!
    i18n.registerMessages(flattenMessages(assemblyMessagesZhCN, 'iotAssembly'))
    i18n.registerMessages(flattenMessages(modelMessagesZhCN, 'iotModels'))
    i18n.registerMessages(flattenMessages(setupMessagesZhCN, 'iotSetup'))
    i18n.registerMessages(flattenMessages(iotIngestionMessages, 'iotIngestion'))
    installAssemblyPanels(ctx)
  }
}
