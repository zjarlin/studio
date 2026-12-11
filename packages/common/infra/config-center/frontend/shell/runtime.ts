import type { Context } from '@deepseek-ai/cordis'
import type {
  ConfigurationCenterInput,
  SettingsPersistencePort,
  ConfigurationCenterService,
  CustomConfig,
  CustomConfigHandle
} from '../../shared/index.ts'
import { createShellConfiguration, type ShellConfiguration } from './application.ts'
import { publishAppConfig, DEFAULT_APP_CONFIG, appConfig } from './active.ts'
import { HOST_CONFIG, HOST_CONFIGURATION } from '../../shared/index.ts'

/** 把配置中心实现接入 Cordis，并绑定会话刷新与 Fiber 清理。 */
export async function installConfigurationCenter(
  root: Context,
  input: ConfigurationCenterInput,
  persistence?: SettingsPersistencePort
): Promise<void> {
  const runtime = createShellConfiguration(
    input.build,
    input.platform,
    persistence,
    // 运行期配置的那一次 GET 也走宿主的「网络那一跳」（`HOST_NETWORK_FETCH`）：
    // apiBase 拼接、鉴权刷新与错误文案都在那一层，绕过它就成了第二条通路。
    // 不传就是浏览器 fetch。
    input.fetcher
  )
  root.effect(() => {
    publishAppConfig(runtime.appConfig)
    return () => {
      runtime.dispose()
      if (appConfig === runtime.appConfig) publishAppConfig(DEFAULT_APP_CONFIG)
    }
  })
  const service = createCordisConfigurationService(runtime)
  // 唯一注册表：容器绑定 `HOST_CONFIG`（端口对象）与 `HOST_CONFIGURATION`（Cordis 服务）。
  // `bind` 回调不再需要 —— 端口模块直接从容器读同一份 `runtime`。
  root.di.bindInstance(HOST_CONFIG, {
    appConfig: runtime.appConfig,
    settings: runtime.settings,
    settingsSaveState: runtime.settingsSaveState,
    resetSettings: runtime.resetSettings,
    reloadSettings: runtime.reloadSettings,
    resolveAssetUrl: runtime.resolveAssetUrl
  })
  root.di.bindInstance(HOST_CONFIGURATION, service, {
    cordisValue: (value) => value
  })
  await runtime.initializeConfigurationCenter()
}

function createCordisConfigurationService(
  runtime: ShellConfiguration
): ConfigurationCenterService<ShellConfiguration> {
  return {
    value: runtime,
    registerCustomConfig<T extends Record<string, unknown>>(
      fiber: Context,
      config: CustomConfig<T>
    ): CustomConfigHandle<T> {
      const handle = runtime.customConfig(config)
      fiber.effect(() => () => handle.dispose(), `host:configuration.custom(${config.id})`)
      return handle
    }
  }
}
