import type { VariableReading } from '@scada-host/workspace/desktop.ts'

export interface VariableRuntime {
  revision: string
  enabled: boolean
  intervalMillis: number
  historyEnabled: boolean
  retentionDays: number
  lastRunAt?: number
  status: string
  values: VariableReading[]
  errors: string[]
}

export interface VariableHistory {
  id: string
  configurationRevision: string
  sampledAt?: number
  recordedAt: number
  value: number | string | boolean | null
  quality: string
  message?: string
}
