import { readBuildConfiguration } from '@zjarlin/config-center'
import { createShellConfiguration } from '@ui-kit/config/application'

export type { AppConfig, AppSettings, DevToolsConfiguration } from '@ui-kit/config/application'

// 宿主只提供构建期环境；运行期配置、偏好与主题行为由共享工厂维护。
export const {
  appConfig,
  settings,
  settingsSaveState,
  resetSettings,
  resolveAssetUrl,
  initializeConfigurationCenter,
  configurationCenterState,
  dispose
} = createShellConfiguration(readBuildConfiguration(import.meta.env))

if (import.meta.hot) {
  import.meta.hot.dispose(dispose)
}
