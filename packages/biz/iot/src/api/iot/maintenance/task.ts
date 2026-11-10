import request from '@ui-kit/http'

export interface MaintenanceTask {
  id: string
  maintenancePlanId: string | null
  orderNo: string | null
  planName: string | null
  deviceName: string | null
  deviceLocation: string | null
  createTime: string
  plannedTime: string
  overdueTime: string
  completeTime: string | null
  handlerName: string | null
  handlerMobile: string | null
  workOrderStatus: string | null
  statusName: string | null
  maintenanceResult: string | null
  images: string[]
  itemChecklist: string[]
  tools: string | null
  standard: string | null
  notice: string | null
  version: number
}
export interface MaintenancePlan {
  id: string
  maintenanceType?: string
  device?: { name?: string }
  handlerName?: string
  handlerMobile?: string
  itemChecklist?: string[]
  tools?: string
  standard?: string
  notice?: string
}
export interface CreateMaintenanceTask {
  maintenancePlanId: string
  handlerName: string
  handlerMobile: string
  plannedTime: string
  overdueTime: string
  itemChecklist: string[]
  tools: string
  standard: string
  notice: string
}
export interface TaskPageQuery {
  keyword?: string
  taskStatus?: string
  pageNo: number
  pageSize: number
}
export const getTask = (id: string) =>
  request.get<MaintenanceTask>({ url: '/iot/maintenance-task/detail', params: { id } })
export const getTaskPage = async (params: TaskPageQuery) => {
  const page = await request.get<{ list: MaintenanceTask[]; total: string | number }>({
    url: '/iot/maintenance-task/view-page',
    params
  })
  return { ...page, total: Number(page.total) }
}
export const getHistory = async (params: { id: string; pageNo: number; pageSize: number }) => {
  const page = await request.get<{ list: MaintenanceTask[]; total: string | number }>({
    url: '/iot/maintenance-task/history-page',
    params
  })
  return { ...page, total: Number(page.total) }
}
export const createTask = (data: CreateMaintenanceTask) =>
  request.post<{ id: string }>({ url: '/iot/maintenance-task/create', data })
export const deleteTask = (id: string) =>
  request.delete<boolean>({ url: '/iot/maintenance-task/delete', params: { id } })
export const deleteTasks = (ids: string[]) =>
  request.delete<boolean>({
    url: '/iot/maintenance-task/delete-list',
    params: { ids: ids.join(',') }
  })
export const getPlans = () =>
  request.get<MaintenancePlan[]>({ url: '/iot/maintenance-plan/simple-list' })

export const taskDetailPath = '/maintenance/tasks/detail'
export const taskListPath = '/Maintenance/taskList/index'
export const statusOptions = [
  { value: '0', label: '待处理' },
  { value: '1', label: '处理中' },
  { value: '2', label: '已完成' },
  { value: '3', label: '已逾期' },
  { value: '4', label: '已取消' }
]
export const statusType = (
  status: string | null
): 'primary' | 'success' | 'warning' | 'danger' | 'info' =>
  (({ '0': 'warning', '1': 'primary', '2': 'success', '3': 'danger', '4': 'info' }) as const)[
    status ?? ''
  ] ?? 'info'
