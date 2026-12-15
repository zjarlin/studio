import type { Context } from '@deepseek-ai/cordis'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest,
  type CompiletimePluginType,
} from '@zjarlin/cordis-ext/backend'
import { HostGrmCompiletimePlugin } from '@zjarlin/tgm-ext/host-plugin'
import { ConfigCenterService } from '../../shared/index.ts'
import { applyConfigCenterRuntime } from '../../shared/environment/config.ts'
import { ENV } from './env.ts'
import { ConfigCatalogService } from '../infra-config/catalog-service.ts'
import { createLogger } from './logger.ts'

/**
 * 业务库已连接后，用配置中心覆盖可运行期配置；数据库连接键保留启动引导语义。
 *
 * ## 为什么这个插件住在 config-center
 *
 * 它做的事是「读配置中心的 `category = env` 行、按拒绝清单过滤、原地覆盖 `Env`」——
 * 三件都是本包的领域知识：`applyConfigCenterRuntime` 与 `ConfigCenterService` 在
 * `../shared`，`createLogger` 与 `ENV` 在 `./`。住在宿主时，宿主必须同时 import
 * 本包的三个子路径才能把它写出来，等于宿主替本包保存了一份「怎么自己用自己」的知识。
 *
 * ## 为什么 `dependsOn` 是 tgm-ext 的 ORM 插件
 *
 * 覆盖动作要读库（`DatabaseConfigCenter` 注入 `GRM_DB`），而 `GRM_DB` 由 ORM 插件发布。
 * 这里能直接 import `HostGrmCompiletimePlugin` 是因为依赖方向是
 * `config-center → tgm-ext`，与本包 `service.ts` 注入 `GRM_DB` 的方向一致，不成环。
 */
@Single(CompiletimePlugin)
export class HostConfigCenterCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: '配置中心',
    description: '连接业务库后读取 env 配置，并覆盖进程环境中的运行期值。',
  }

  override readonly phase = 'after-app' as const
  override readonly dependsOn: readonly CompiletimePluginType[] = [HostGrmCompiletimePlugin]

  override async apply(root: Context): Promise<void> {
    const env = root.di.get(ENV)
    const center = root.di.get(ConfigCenterService)
    const logger = createLogger(env)
    root.di.get(ConfigCatalogService).captureDefaults(env)
    await applyConfigCenterRuntime(env, center, (ignored) => {
      // 引导期键（连库 / 迁移 / 监听）此时已经用完，配置中心再下发改不动任何东西。
      // 静默跳过会让运维以为「界面上改了、已经生效」，所以必须留一条。
      logger.warn('这些键只能由启动环境设置，已忽略配置中心的值', { keys: ignored })
    })
  }
}
