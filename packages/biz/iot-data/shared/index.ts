export type EntityId = string | number
export type EntityInput = Record<string, any>

export type ServiceToken<T> = symbol & { readonly __serviceType?: T }

export interface EntityRecord extends EntityInput {
  id: EntityId
}

export interface IotDeviceDataRecord extends EntityRecord {
  deviceId?: EntityId
  attributeKey: string
  attributeValue: string
  description?: string
  uploadTime: string
}

export interface PageResult<T extends EntityRecord = EntityRecord> {
  list: T[]
  total: number | string
}

export interface IotDeviceDataService<T extends IotDeviceDataRecord = IotDeviceDataRecord> {
  getIotDeviceDataPage(params: Record<string, unknown>): Promise<PageResult<T>>
  getIotDeviceData(id: EntityId): Promise<T>
  listIotDeviceDataByCondition(data?: EntityInput): Promise<T[]>
}

export const IOT_DEVICE_DATA_SERVICE_NAME = 'iot.device-data.service'

/** 设备遥测数据服务的运行时 token。 */
export const IOT_DEVICE_DATA_SERVICE = Symbol.for(
  IOT_DEVICE_DATA_SERVICE_NAME,
) as ServiceToken<IotDeviceDataService>
