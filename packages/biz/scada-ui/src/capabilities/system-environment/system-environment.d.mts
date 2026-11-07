// 系统环境（白皮书 §6）的公开契约。

export const ARCHITECTURES: string[]

export interface SoftwareMatrixEntry {
  arch: string
  cpus: { cpu: string[]; systems: string[] }[]
}

export const SOFTWARE_MATRIX: SoftwareMatrixEntry[]

export interface ReferenceConfig {
  points: number
  bits: string
  cpuCores: number
  cpuGhz: number
  memoryGb: number
  diskTb: number
  network: string
}

export const REFERENCE_CONFIGS: ReferenceConfig[]

export function listArchitectures(): { arch: string; cpus: string[] }[]
export function supportedSystems(arch: string, cpu: string): string[]
export function validateDeployment(arch: string, cpu: string, system: string): { supported: boolean; arch: string; cpu: string; system: string; systems: string[] }
export function recommendConfig(points: number, options?: { concurrentClients?: number }): ReferenceConfig & { pointsRequested: number; beyondReference: boolean; note: string }
export function assessConfig(points: number, actual: { cpuCores?: number; memoryGb?: number; diskTb?: number; bits?: string }): {
  reference: ReferenceConfig
  checks: { field: string; actual: number; required: number; meets: boolean }[]
  bits: { actual: string | null; required: string; meets: boolean }
  meets: boolean
}
export function referenceSummary(): { tiers: number; maxPoints: number; architectures: number }
