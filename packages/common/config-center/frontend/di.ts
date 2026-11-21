import type { Context } from '@deepseek-ai/cordis'
import { CompiletimePlugin, Single } from '@zjarlin/cordis-ext/frontend'
import { CONFIGURATION_CENTER_INPUT } from '../shared/index.ts'
import { installConfigurationCenter } from './runtime.ts'

@Single(CompiletimePlugin)
export class ConfigurationCenterCompiletimePlugin extends CompiletimePlugin {
  override readonly phase = 'before-app' as const

  override apply(root: Context): Promise<void> {
    return installConfigurationCenter(root, root.di.get(CONFIGURATION_CENTER_INPUT))
  }
}
