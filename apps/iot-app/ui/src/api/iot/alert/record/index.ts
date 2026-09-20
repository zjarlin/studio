import request from '@/config/axios'
import type { EntityId, PageResult } from '@/api/iot/rule/scene'

export type FaultAlarmLevel = 'SERIOUS' | 'NORMAL'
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

export const FaultAlarmApi = {
  async getPage(params: FaultAlarmPageQuery): Promise<PageResult<FaultAlarmRecord>> {
    const page = await request.get<{
      list?: FaultAlarmRecord[]
      total?: number | string
    }>({ url: '/iot/fault-alarm/page-list', params })
    return {
      list: page.list ?? [],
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
