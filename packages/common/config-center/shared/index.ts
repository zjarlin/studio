import { createToken } from '@zjarlin/cordis-ext/frontend'
import type { Context } from '@deepseek-ai/cordis'
import type { SettingsPersistencePort, ShellSettingsPort, ShellPlatform } from './settings.ts'
export type { AppConfigLike, AppSettings, SettingsPersistencePort, ShellSettingsPort, ShellPlatform } from './settings.ts'
import type { BuildConfiguration } from '../frontend/env.ts'

/** 业务插件贡献给配置中心的命名配置。 */
export interface CustomConfig<T extends Record<string, unknown>> {
  readonly id: string
  readonly defaults: T
  readonly normalize?: (value: unknown, fallback: T) => T
}

/** 配置中心返回给业务插件的活配置句柄。 */
export interface CustomConfigHandle<T extends Record<string, unknown> = Record<string, unknown>> {
  readonly id: string
  readonly value: Readonly<T>
  update(patch: Partial<T>): void
  reset(): void
  dispose(): void
}

/** 配置中心实现暴露给自治插件的最小状态形状。 */
export interface ConfigurationCenterValue {
  readonly appConfig: Record<string, unknown>
}

/** 宿主注入的配置中心实现；实现可以持有更具体的配置类型。 */
export interface ConfigurationCenterRuntime<
  TValue extends ConfigurationCenterValue = ConfigurationCenterValue,
> {
  readonly appConfig: TValue['appConfig']
  initializeConfigurationCenter(): Promise<TValue['appConfig']>
  customConfig<T extends Record<string, unknown>>(
    config: CustomConfig<T>,
  ): CustomConfigHandle<T>
  reloadSettings(): Promise<void>
  dispose(): void
}

/** 配置中心通过 Cordis 暴露给业务插件的服务契约。 */
export interface ConfigurationCenterService<
  TValue extends ConfigurationCenterValue = ConfigurationCenterValue,
> {
  readonly value: TValue
  registerCustomConfig<T extends Record<string, unknown>>(
    owner: Context,
    config: CustomConfig<T>,
  ): CustomConfigHandle<T>
}

/** 与具体响应式库无关的会话修订订阅端口。 */
export interface SessionRevisionSource {
  subscribe(listener: () => void): () => void
}

/** 宿主只提供配置实现和会话变化输入，配置中心插件负责其余生命周期。 */
export interface ConfigurationCenterInput {
  readonly build: BuildConfiguration
  readonly platform: ShellPlatform
  readonly persistence?: SettingsPersistencePort
  bind?(service: ShellSettingsPort): () => void
  readonly sessionRevision: SessionRevisionSource
}

export const CONFIGURATION_CENTER_INPUT = createToken<ConfigurationCenterInput>(
  'configuration-center-input',
)
