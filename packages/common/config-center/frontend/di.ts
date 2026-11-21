import type { Context } from '@deepseek-ai/cordis'
import { CompiletimePlugin, Single } from '@zjarlin/cordis-ext/frontend'
import {
  CONFIGURATION_CENTER_INPUT,
  type ConfigurationCenterInput,
  type ConfigurationCenterService,
  type CustomConfig,
  type CustomConfigHandle,
} from '../shared/index.ts'

/** 把配置中心实现接入 Cordis，并绑定会话刷新与 Fiber 清理。 */
@Single(CompiletimePlugin)
export class ConfigurationCenterCompiletimePlugin extends CompiletimePlugin {
  override readonly phase = 'before-app' as const

  override async apply(root: Context): Promise<void> {
    const input = root.di.get(CONFIGURATION_CENTER_INPUT)
    const service = createCordisConfigurationService(root, input)
    root.provide('host:configuration', service)
    await input.service.initializeConfigurationCenter()
  }
}

function createCordisConfigurationService(
  owner: Context,
  input: ConfigurationCenterInput,
): ConfigurationCenterService {
  const service: ConfigurationCenterService = {
    value: input.service,
    registerCustomConfig<T extends Record<string, unknown>>(
      fiber: Context,
      config: CustomConfig<T>,
    ): CustomConfigHandle<T> {
      const handle = input.service.customConfig(config)
      fiber.effect(
        () => () => handle.dispose(),
        `host:configuration.custom(${config.id})`,
      )
      return handle
    },
  }

  owner.effect(
    () => {
      const unsubscribe = input.sessionRevision.subscribe(() => {
        void input.service.reloadSettings()
      })
      return () => {
        unsubscribe()
        input.service.dispose()
      }
    },
    'host:configuration.lifecycle',
  )
  return service
}
