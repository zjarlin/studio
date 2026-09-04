import { createSettingsRegistry } from './registry'
import type { Settings } from './settings'

interface SettingsModule {
  default: Settings
}

const modules = import.meta.glob<SettingsModule>('../features/*/settings.ts', { eager: true })
export const settingsContributions = Object.entries(modules)
  .sort(([left], [right]) => left.localeCompare(right))
  .map(([, module]) => module.default)

export const settingsRegistry = createSettingsRegistry(settingsContributions)
