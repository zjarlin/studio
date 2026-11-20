import request from '@ui-kit/http'
import type { EntityId, PageResult } from '@ui-kit/types'

/**
 * 告警级别：规则引擎写 NORMAL/SERIOUS，告警配置字典写 1/3/5，
 * 画面位号告警写 HI/HIHI/LO/LOLO/ALARM。这里保留字符串，展示统一走
 * `./alarm/alarmSocket.mjs` 的 alarmLevelLabel。
 */
export type FaultAlarmLevel = string
export type FaultAlarmProcessStatus = 'PENDING' | 'PROCESSING' | 'PROCESSED'

export interface FaultAlarmRecord {
  id: EntityId
  deviceCode?: string
  deviceName?: string
  categoryIds: EntityId[]
  categoryNames: string[]
  alarmLevel?: FaultAlarmLevel
  alarmContent?: string
  installLocation?: string
  processor?: {
    id?: EntityId
    username?: string
    nickname?: string
    realname?: string
    mobile?: string
  }
  processorMobile?: string
  alarmTime?: string
  processStatus?: FaultAlarmProcessStatus
  ruleName?: string
  processDescription?: string
  processTime?: string
}

export interface FaultAlarmPageQuery {
  pageNo: number
  pageSize: number
  deviceCode?: string
  deviceName?: string
  ruleName?: string
  alarmLevel?: FaultAlarmLevel
  processStatus?: FaultAlarmProcessStatus
  alarmTime?: string[]
}

interface FaultAlarmEntity extends Omit<FaultAlarmRecord, 'categoryIds' | 'categoryNames'> {
  device?: {
    id: EntityId
    deviceKey?: string
    name?: string
    address?: string
    categories?: { id: EntityId; name?: string }[]
  } | null
}

/** 状态机一次转换，用于告警记录页的轨迹展示。 */
export interface LifecycleEventView {
  id: EntityId
  eventType: string
  fromState?: string | null
  toState: string
  actorId?: EntityId | null
  note?: string | null
  occurredAt?: string | null
}

/** 一条通知投递回执；后端以告警 id 作为 event_id 关联。 */
export interface DeliveryReceiptView {
  id: EntityId
  eventId: string
  channel: number
  recipient?: string | null
  state: string
  attempts: number
  sentAt?: string | null
  error?: string | null
  createdAt?: string | null
}

export interface AlarmLifecycleDetail {
  alarmId: EntityId
  lifecycleState?: string | null
  firingSince?: string | null
  clearSince?: string | null
  ackBy?: EntityId | null
  ackAt?: string | null
  lastNotifiedAt?: string | null
  recoverTime?: string | null
  events: LifecycleEventView[]
  deliveries: DeliveryReceiptView[]
}

export const AlarmLifecycleApi = {
  detail(id: EntityId): Promise<AlarmLifecycleDetail> {
    return request.get({ url: '/iot/alarm-lifecycle/detail', params: { alarmId: id } })
  },
  acknowledge(id: EntityId): Promise<boolean> {
    return request.post({ url: '/iot/alarm-lifecycle/acknowledge', data: { alarmId: id } })
  },
  recover(id: EntityId): Promise<boolean> {
    return request.post({ url: '/iot/alarm-lifecycle/recover', data: { alarmId: id } })
  }
}

export const FaultAlarmApi = {
  async getPage(params: FaultAlarmPageQuery): Promise<PageResult<FaultAlarmRecord>> {
    const page = await request.get<{
      list?: FaultAlarmEntity[]
      total?: number | string
    }>({ url: '/iot/fault-alarm/page', params })
    return {
      list: (page.list ?? []).map((alarm) => ({
        ...alarm,
        deviceCode: alarm.device?.deviceKey,
        deviceName: alarm.device?.name,
        categoryIds: alarm.device?.categories?.map((category) => category.id) ?? [],
        categoryNames: alarm.device?.categories?.flatMap((category) => category.name ? [category.name] : []) ?? [],
        installLocation: alarm.device?.address,
        processorMobile: alarm.processor?.mobile
      })),
      total: Number(page.total ?? 0)
    }
  },

  process(id: EntityId, processDescription: string): Promise<boolean> {
    return request.post({
      url: '/iot/fault-alarm/process',
      data: { id, processDescription }
    })
  }
}
