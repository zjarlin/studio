import type { IotDriverHealthVO } from '../../../../shared/index.ts'

type DriverTagType = 'primary' | 'success' | 'info' | 'warning' | 'danger'

export const driverHealthStatus = (health?: IotDriverHealthVO | null) => {
  return health?.status || 'UNKNOWN'
}

export const driverHealthStatusLabel = (health?: IotDriverHealthVO | null) => {
  const status = driverHealthStatus(health)
  const labels: Record<string, string> = {
    UP: '正常',
    DEGRADED: '警告',
    DOWN: '异常',
    UNKNOWN: '未测试'
  }
  return labels[status] || status
}

export const driverHealthTagType = (health?: IotDriverHealthVO | null): DriverTagType => {
  const status = driverHealthStatus(health)
  const types: Record<string, DriverTagType> = {
    UP: 'success',
    DEGRADED: 'warning',
    DOWN: 'danger',
    UNKNOWN: 'info'
  }
  return types[status] || 'info'
}

export const driverRegisteredLabel = (registered?: boolean) => {
  if (registered === true) {
    return '已注册'
  }
  if (registered === false) {
    return '未注册'
  }
  return '未知'
}

export const driverRegisteredTagType = (registered?: boolean): DriverTagType => {
  if (registered === true) {
    return 'success'
  }
  if (registered === false) {
    return 'danger'
  }
  return 'info'
}
