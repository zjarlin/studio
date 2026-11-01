import request from '@/config/axios'
import type { WorkOrderHandleReqVO, WorkOrderVO } from '@iot-workorder/api/iot/workorder'

export interface FaultReportCreateReqVO {
  deviceId?: number
  deviceName?: string
  deviceType?: string
  deviceLocation?: string
  description?: string
  sourceFileIds?: number[]
  projectId?: number
  projectName?: string
  reporterName?: string
  reporterMobile?: string
  longitude?: number
  latitude?: number
  locationName?: string
}

export const FaultReportApi = {
  getFaultReportPage: async (params: any) => {
    return await request.get<PageResult<WorkOrderVO[]>>({ url: '/iot/fault-report/page', params })
  },
  createFaultReport: async (data: FaultReportCreateReqVO) => {
    return await request.post<number>({ url: '/iot/fault-report/create', data })
  },
  handleFaultReport: async (data: WorkOrderHandleReqVO) => {
    return await request.put<boolean>({ url: '/iot/fault-report/handle', data })
  }
}
