import type {
  EntityId,
  EntityInput,
  IotDeviceDataRecord,
  PageResult,
  ServiceToken
} from './types.ts'

/**
 * 遥测数据服务：宿主页面与独立入口共用的**唯一**读接口。
 *
 * 宿主实现（`shared/api.ts`）打 `/iot/device-data/*`；独立入口由 SPI 适配器实现。
 * 页面只认这个接口，因此「后端 / 内存 / 自定义采集」三种数据源对页面完全透明。
 */
export interface IotDeviceDataService {
  getIotDeviceDataPage(params: Record<string, unknown>): Promise<PageResult<IotDeviceDataRecord>>
  getIotDeviceData(id: EntityId): Promise<IotDeviceDataRecord>
  listIotDeviceDataByCondition(data?: EntityInput): Promise<IotDeviceDataRecord[]>
  /**
   * 实时采集回调：采集侧每来一批就调用 listener。
   *
   * 返回退订函数；没有实时能力时整个方法缺省。页面只在它存在时显示「实时采集已连接」。
   */
  subscribe?(listener: () => void): () => void
}

export const IOT_DEVICE_DATA_SERVICE_NAME = 'iot.device-data.service'

/** 设备遥测数据服务的运行时 token。 */
export const IOT_DEVICE_DATA_SERVICE = Symbol.for(
  IOT_DEVICE_DATA_SERVICE_NAME,
) as ServiceToken<IotDeviceDataService>
