import { messages as shellMessages } from './zh-CN'
import { messages as accountMessages } from '@ui-kit/features/account/messages'
import { messages as scadaMessages } from '@zjarlin/scada-ui/src/i18n/messages'
import { zhCN as iotAssemblyMessages } from '@iot/views/iot/assembly/messages'
import { zhCN as iotModelMessages } from '@iot/views/iot/assembly/modelMessages'
import { zhCN as iotSetupMessages } from '@iot/views/iot/assembly/setupMessages'
import { zhCN as iotIngestionMessages } from '@iot/views/iot/ingestion/messages'
import { flattenMessages } from './flatten.mjs'

// 扁平键表（'scada.graphics.save' 这类带点号的整串键）是宿主既有约定。
// vue-i18n 装配时用 flatJson 保留整串键，避免把点号当成嵌套路径。
//
// ⚠️ 不要把这张表直接交给 createI18n 的 messages 选项：
// handleFlatJson() 会**原地删改**传入的对象，把 'app.home' 改写成 { app: { home } }，
// 于是本模块 t() 的扁平查表全部落空，全站退化成原样输出键名。
// 装配时必须先复制一份（见 copyMessages）。
export const messages: Record<string, string> = {
  ...shellMessages,
  ...accountMessages,
  // 注意：登录页词条（`login.*`）不在这里 —— 它们随登录页组件一起搬进了
  // `@zjarlin/feature-login`（词条与用它们的组件必须同包，否则没装功能包的宿主
  // 只能看到直出的键名）。该包的组件用自己的 `t()` 兜底；宿主若要让 vue-i18n 也
  // 解析 `login.*`，需自行把 `@zjarlin/feature-login/messages` 合并进
  // `configureHostI18n`（水处理宿主当前没合并，见 `ui/src/main.ts`）。
  // 组态画布与其余 studio 页面共用一份词条；键本身就是 `scada.*` 扁平键。
  ...scadaMessages,
  // IoT 页面包的词条按模块自带命名空间（iotAssembly / iotModels / iotSetup / iotIngestion）。
  // 这四个模块同时被 `t()`（扁平键 / 全局点名）和 `tm()`（取子树，如 connectionOptionLabels）
  // 使用，所以统一摊成带完整点号路径的整串键：vue-i18n 的 flatJson 会再展开成嵌套结构。
  ...flattenMessages(iotAssemblyMessages, 'iotAssembly'),
  ...flattenMessages(iotModelMessages, 'iotModels'),
  ...flattenMessages(iotSetupMessages, 'iotSetup'),
  ...flattenMessages(iotIngestionMessages, 'iotIngestion')
}

/** 给 vue-i18n 的副本：flatJson 会原地改写入参，不能再让运行期 t() 共用同一个对象。 */
export const copyMessages = (): Record<string, string> => ({ ...messages })

export const t = (key: string): string => messages[key] ?? key
