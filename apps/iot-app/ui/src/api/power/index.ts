import request from '@/config/axios'

export interface PlanListItem {
  planId: number
  planName: string
  planStatus: string
  planStatusDictText?: string
}

export interface ExecutionDevice {
  deviceId: number
  deviceName: string
  limitCurrent: number | null
  actualCurrent: number | null
  outOfPlanFlag: boolean
  processStatus: string
  processStatusDictText?: string
  expectedStatus: string
  expectedStatusDictText?: string
  actualStatus: string | null
  actualStatusDictText?: string
}

export interface ExecutionStage {
  startTime: string
  endTime: string
  devices: ExecutionDevice[]
}

export interface ExecutionProgress {
  planId: number
  planTitle: string
  planStatus: string
  planStatusDictText?: string
  taskStatus: string | null
  taskStatusDictText?: string
  timeStages: ExecutionStage[]
}

export interface MonitoringDevice {
  id: number
  name: string | null
  categoryName: string | null
  group: 'RUNNING' | 'STARTABLE' | 'BLOCKED'
  workStatus: string
  currentAmpere: number | null
  ratedCurrentAmpere: number | null
  latestCurrentAt: number | null
  currentDataAgeSeconds: number | null
  phaseStartedAt: number | null
  phaseElapsedSeconds: number | null
  inferenceConfidence: string
  inferenceBasis: string
  connectionStatus: string
  dataStatus: string
  currentSourceStatus: string
  currentSourceIdentifiers: string[]
  deviceThreeColor: string | null
  durationProfile: {
    sampleCount: number
    heatingMedianSeconds: number | null
    holdingMedianSeconds: number | null
    coolingElectricalMedianSeconds: number | null
    confidence: string
  } | null
  blockReasons: Array<{ code: string; message: string }>
}

export interface MonitoringSnapshot {
  snapshotStatus: 'FRESH' | 'STALE' | 'UNAVAILABLE' | string
  evaluatedAt: number | null
  refreshIntervalSeconds: number
  currentSource: string
  inferenceNotice: string
  activeRulePlans: Array<{ id: number; name: string }>
  runningDevices: MonitoringDevice[]
  startableDevices: MonitoringDevice[]
  blockedDevices: MonitoringDevice[]
  recommendation: {
    startableDeviceIds: number[]
    blockedDeviceIds: number[]
    generatedAt: number | null
  }
}

export const listExecutionPlans = () =>
  request.get<PlanListItem[]>({ url: '/power/execution-progress/plans' })

export const getExecutionProgress = (planId: number) =>
  request.get<ExecutionProgress>({ url: '/power/execution-progress', params: { planId } })

export const getRuntimeSnapshot = () =>
  request.get<MonitoringSnapshot>({ url: '/ai/power/runtime-monitoring/snapshot' })
