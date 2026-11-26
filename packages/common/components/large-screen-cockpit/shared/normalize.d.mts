import type { CockpitConfig, CockpitSelection } from './contracts.ts'

export declare const EMPTY_COCKPIT_CONFIG: Readonly<CockpitConfig>
export declare function normalizeCockpitConfig(value: unknown): CockpitConfig
export declare function selectionOf(config: Readonly<CockpitConfig> | undefined): CockpitSelection | undefined
