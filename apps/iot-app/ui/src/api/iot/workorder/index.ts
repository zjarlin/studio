import request from '@/config/axios'

export enum WorkOrderTypeEnum {
  MAINTENANCE = 1,
  REPAIR = 2,
  PATROL = 3,
  FAULT_REPORT = 4
}

export enum WorkOrderStatusEnum {
  PENDING = 0,
  PROCESSING = 1,
  COMPLETED = 2,
  OVERDUE = 3,
  CANCELLED = 4
}

export type WorkOrderStatusTagType = 'primary' | 'success' | 'warning' | 'danger' | 'info'

export interface WorkOrderFileVO {
  id: number
  name: string
  url: string
  type?: string
}

export interface WorkOrderVO {
  id: number
  orderNo: string
  type: number
  typeName: string
  status: number
  statusName: string
  title?: string
  projectId?: number
  projectName?: string
  deviceId?: number
  deviceName?: string
  deviceLocation?: string
  deviceImage?: string
  orderCategory?: string
  description?: string
  sourceFileIds?: number[]
  sourceFiles?: WorkOrderFileVO[]
  planTime?: string
  deadlineTime?: string
  reporterId?: number
  reporterName?: string
  reporterMobile?: string
  reportTime?: string
  handlerId?: number
  handlerName?: string
  handlerMobile?: string
  handleContent?: string
  handleFileIds?: number[]
  handleFiles?: WorkOrderFileVO[]
  handleTime?: string
  patrolPointNo?: string
  patrolPointName?: string
  longitude?: number
  latitude?: number
  locationName?: string
  createTime?: string
}

export interface WorkOrderStatisticsVO {
  total: number
  pending: number
  processing: number
  completed: number
  overdue: number
  statusList?: Array<{ status: number; name: string; count: number }>
  typeList?: Array<{ type: number; name: string; count: number }>
}

export interface WorkOrderCreateReqVO {
  type: number
  title?: string
  status?: number
  projectId?: number
  projectName?: string
  deviceId?: number
  deviceName?: string
  deviceLocation?: string
  deviceImage?: string
  orderCategory?: string
  description?: string
  sourceFileIds?: number[]
  planTime?: string
  deadlineTime?: string
  reporterName?: string
  reporterMobile?: string
  handlerId?: number
  handlerName?: string
  handlerMobile?: string
  patrolPointNo?: string
  patrolPointName?: string
  longitude?: number
  latitude?: number
  locationName?: string
}

export interface WorkOrderHandleReqVO {
  id: number
  handleContent?: string
  handleFileIds?: number[]
  handlerName?: string
  handlerMobile?: string
  longitude?: number
  latitude?: number
  locationName?: string
}

export interface PatrolRecordVO {
  id: number
  idempotencyKey: string
  workOrderId: number
  workOrderNo?: string
  patrolPointNo: string
  patrolPointName?: string
  resultContent?: string
  fileIds?: number[]
  files?: WorkOrderFileVO[]
  longitude?: number
  latitude?: number
  locationName?: string
  inspectorId?: number
  inspectorName?: string
  inspectTime?: string
  createTime?: string
}

export interface PatrolRecordSaveReqVO {
  id?: number
  idempotencyKey: string
  workOrderId: number
  patrolPointNo: string
  patrolPointName?: string
  resultContent?: string
  fileIds?: number[]
  longitude?: number
  latitude?: number
  locationName?: string
  inspectTime?: string
}

export const WORK_ORDER_STATUS_OPTIONS: Array<{
  label: string
  value: WorkOrderStatusEnum
  type: WorkOrderStatusTagType
}> = [
  { label: '待办', value: WorkOrderStatusEnum.PENDING, type: 'info' },
  { label: '进行中', value: WorkOrderStatusEnum.PROCESSING, type: 'warning' },
  { label: '已完成', value: WorkOrderStatusEnum.COMPLETED, type: 'success' },
  { label: '已逾期', value: WorkOrderStatusEnum.OVERDUE, type: 'danger' },
  { label: '已取消', value: WorkOrderStatusEnum.CANCELLED, type: 'info' }
]

export const WORK_ORDER_TYPE_OPTIONS = [
  { label: '保养工单', value: WorkOrderTypeEnum.MAINTENANCE },
  { label: '维修工单', value: WorkOrderTypeEnum.REPAIR },
  { label: '巡检工单', value: WorkOrderTypeEnum.PATROL },
  { label: '故障上报', value: WorkOrderTypeEnum.FAULT_REPORT }
]

export const getStatusLabel = (status?: number) =>
  WORK_ORDER_STATUS_OPTIONS.find((item) => item.value === status)?.label || '-'

export const getStatusTagType = (status?: number) =>
  WORK_ORDER_STATUS_OPTIONS.find((item) => item.value === status)?.type || 'info'

export const getTypeLabel = (type?: number) =>
  WORK_ORDER_TYPE_OPTIONS.find((item) => item.value === type)?.label || '-'

export const WorkOrderApi = {
  getWorkOrderStatistics: async (params: any) => {
    return await request.get<WorkOrderStatisticsVO>({ url: '/iot/work-order/statistics', params })
  },
  getWorkOrderPage: async (params: any) => {
    return await request.get<PageResult<WorkOrderVO[]>>({ url: '/iot/work-order/page', params })
  },
  getWorkOrder: async (id: number) => {
    return await request.get<WorkOrderVO>({ url: '/iot/work-order/get?id=' + id })
  },
  createWorkOrder: async (data: WorkOrderCreateReqVO) => {
    return await request.post<number>({ url: '/iot/work-order/create', data })
  },
  startWorkOrder: async (id: number) => {
    return await request.put<boolean>({ url: '/iot/work-order/start?id=' + id })
  },
  completeWorkOrder: async (data: WorkOrderHandleReqVO) => {
    return await request.put<boolean>({ url: '/iot/work-order/complete', data })
  },
  savePatrolRecord: async (data: PatrolRecordSaveReqVO) => {
    return await request.post<PatrolRecordVO>({ url: '/iot/work-order/patrol-record/save', data })
  },
  getPatrolRecordPage: async (params: any) => {
    return await request.get<PageResult<PatrolRecordVO[]>>({
      url: '/iot/work-order/patrol-record/page',
      params
    })
  },
  getPatrolRecord: async (id: number) => {
    return await request.get<PatrolRecordVO>({ url: '/iot/work-order/patrol-record/get?id=' + id })
  }
}
