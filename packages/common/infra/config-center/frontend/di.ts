import type { Context } from '@deepseek-ai/cordis'
import { CompiletimePlugin, Single, type CompiletimePluginManifest } from '@zjarlin/cordis-ext/frontend'
import { CONFIGURATION_CENTER_INPUT, SettingsPersistencePort } from '../shared/index.ts'
import { installConfigurationCenter } from './shell/runtime.ts'
import './shell/host-configuration.ts'

// 两个管理页的 HTTP 默认实现：环境键值（`ConfigCenterManagementService`）与
// 数据库连接（`DatabaseConnectionService`）。`@Single` 在模块求值期登记，
// 宿主真实注册模块（`ui/src/host/registrations.ts`） 对本包 `./di` 的副作用 import 就能把它们带进来。
// 设置中心的页签贡献 token 在 `@zjarlin/layout` 契约包；消费方由宿主设置抽屉提供，本包不反向 import 壳。
export { HttpConfigCenterManagementServiceImpl } from '../shared/api.ts'
export { HttpDatabaseConnectionServiceImpl } from '../shared/database-connection/api.ts'

@Single(CompiletimePlugin)
export class ConfigurationCenterCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: '运行期配置中心',
    description: '装配应用身份、品牌、偏好与主题。'
  }

  override readonly phase = 'before-app' as const

  override apply(root: Context): Promise<void> {
    const persistence = root.di.get(SettingsPersistencePort, { optional: true })
    return installConfigurationCenter(root, root.di.get(CONFIGURATION_CENTER_INPUT), persistence)
  }
}
