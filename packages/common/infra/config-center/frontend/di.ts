import type { Context } from '@deepseek-ai/cordis'
import { CompiletimePlugin, Single, type CompiletimePluginManifest } from '@zjarlin/cordis-ext/frontend'
import { CONFIGURATION_CENTER_INPUT, SettingsPersistencePort } from '../shared/index.ts'
import { installConfigurationCenter } from './runtime.ts'

@Single(CompiletimePlugin)
export class ConfigurationCenterCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: '运行期配置中心',
    description: '装配应用身份、品牌、偏好与主题。'
  }

  override readonly phase = 'before-app' as const

  override apply(root: Context): Promise<void> {
    const persistence = root.di.useService(SettingsPersistencePort, { optional: true })
    return installConfigurationCenter(root, root.di.useService(CONFIGURATION_CENTER_INPUT), persistence)
  }
}
