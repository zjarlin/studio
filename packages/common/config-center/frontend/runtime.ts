import type { Context } from '@deepseek-ai/cordis'
import type {
  ConfigurationCenterInput,
  SessionRevisionSource,
  ConfigurationCenterService,
  CustomConfig,
  CustomConfigHandle
} from '../shared/index.ts'
import { createShellConfiguration, type ShellConfiguration } from './application.ts'
import { publishAppConfig, DEFAULT_APP_CONFIG, appConfig } from './active.ts'

/** 把配置中心实现接入 Cordis，并绑定会话刷新与 Fiber 清理。 */
export async function installConfigurationCenter(
  root: Context,
  input: ConfigurationCenterInput
): Promise<void> {
  const runtime = createShellConfiguration(input.build, input.platform, input.persistence)
  root.effect(() => {
    publishAppConfig(runtime.appConfig)
    return () => {
      if (appConfig === runtime.appConfig) publishAppConfig(DEFAULT_APP_CONFIG)
    }
  })
  const bind = input.bind
  if (bind) root.effect(() => bind(runtime))
  const service = createCordisConfigurationService(root, runtime, input.sessionRevision)
  root.provide('host:configuration', service)
  await runtime.initializeConfigurationCenter()
}

function createCordisConfigurationService(
  owner: Context,
  runtime: ShellConfiguration,
  sessionRevision: SessionRevisionSource
): ConfigurationCenterService<ShellConfiguration> {
  const service: ConfigurationCenterService<ShellConfiguration> = {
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

  owner.effect(() => {
    const unsubscribe = sessionRevision.subscribe(() => {
      void runtime.reloadSettings()
    })
    return () => {
      unsubscribe()
      runtime.dispose()
    }
  }, 'host:configuration.lifecycle')
  return service
}
