import type { Setting } from '@/spi'

export type { Setting, Settings } from '@/spi'

export interface ContributedSetting extends Setting {
  source: string
  sourceName: string
}

export interface SettingsRegistry {
  load(): Promise<ContributedSetting[]>
  save(settings: readonly ContributedSetting[]): Promise<void>
}
