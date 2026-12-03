import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import { flattenMessages } from '@zjarlin/i18n/flatten'
import { installAssemblyPanels } from './views/iot/assembly/install.ts'
import { zhCN as assemblyMessagesZhCN } from './views/iot/assembly/shared/messages.ts'
import { zhCN as modelMessagesZhCN } from './views/iot/assembly/shared/modelMessages.ts'
import { zhCN as setupMessagesZhCN } from './views/iot/assembly/shared/setupMessages.ts'
import { zhCN as iotIngestionMessages } from './views/iot/ingestion/messages.ts'

/**
 * 「物联详情面板」的市场条目。
 *
 * `defaultEnabled` 而不是 `builtIn`：它是**功能**（产品和设备详情页签、组件库入口），
 * 不是宿主开机接线。`builtIn` 的意思是「卸掉就白屏」，市场不给按钮；而这个包卸掉之后
 * 页面仍然完整可读，只是少了「模型 / 组件 / 接入 / 动作 / 事件 / 实时数据 / 采集历史」
 * 这组页签与「组件库」按钮 —— 那正是用户可能想关掉的东西。
 *
 * 之所以能这么标，是因为页签与工具都是容器里的贡献点（`ctx.di.contribute()` 写入
 * `WorkspacePanelContribution` / `WorkspaceToolContribution`），页面不 import 本包：
 * 装上有、卸掉没，都在运行时决定。
 */
export default createPluginMarketRegistration({
  id: 'iot/assembly-panels',
  name: '物联详情面板',
  description: '注册产品和设备详情扩展面板与组件库入口。',
  category: 'business',
  publisher: '物联装配',
  defaultEnabled: true,
  plugin: {
    name: 'iot/assembly-panels',
    // `di` 与 `host:i18n` 都必须在静态 inject 里声明：贡献点写进容器要读 `ctx.di`，
    // 缺了会在插件构造期抛 `cannot get property "di" without inject`，
    // 症状是整个市场装载中断（页面看起来像「装配包坏了」）。
    inject: ['di', 'host:i18n'],
    apply(ctx) {
      // `inject` 已保证 `host:i18n` 就绪，这里的 `!` 只是让 TS 与契约对齐
      // （Cordis 的 `ctx.get` 类型是可选的，它不区分「已 inject」这件事）。
      const i18n = ctx.get('host:i18n')!
      i18n.registerMessages(flattenMessages(assemblyMessagesZhCN, 'iotAssembly'))
      i18n.registerMessages(flattenMessages(modelMessagesZhCN, 'iotModels'))
      i18n.registerMessages(flattenMessages(setupMessagesZhCN, 'iotSetup'))
      i18n.registerMessages(flattenMessages(iotIngestionMessages, 'iotIngestion'))
      // 贡献直接挂在本次装载的 Fiber 上：卸载即全部摘除，不需要再交回清理函数。
      installAssemblyPanels(ctx)
    },
  },
})
