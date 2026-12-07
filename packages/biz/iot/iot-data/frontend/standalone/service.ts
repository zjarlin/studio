import type {
  DeviceCollectionSpi,
  DeviceDataQuery,
  EntityId,
  EntityInput,
  IotDeviceDataRecord,
  IotDeviceDataService
} from '../../shared/index.ts'
import { MAX_PAGE_SIZE, normalizeQuery } from './query.ts'

function toQuery(params: Record<string, unknown> = {}): DeviceDataQuery {
  return normalizeQuery(params as DeviceDataQuery)
}

/** 详情缺省形状：页面照后端语义渲染一张空白表单，而不是把异常甩给点击事件。 */
export function emptyDeviceDataRecord(id: EntityId): IotDeviceDataRecord {
  return { id, attributeKey: '', attributeValue: '', uploadTime: '' }
}

/**
 * 把 {@link DeviceCollectionSpi} 适配成页面使用的 {@link IotDeviceDataService}。
 *
 * 只有提供了实时订阅函数时才挂上 `subscribe`：页面据此区分「实时采集已连接」和
 * 「仅历史查询」。不要为了接口完整而放一个空实现 —— 那会让页面永远显示实时徽标。
 */
export function createSpiIotDeviceDataService(
  spi: DeviceCollectionSpi,
  subscribe?: (listener: () => void) => () => void
): IotDeviceDataService {
  const service: IotDeviceDataService = {
    getIotDeviceDataPage: (params) => spi.page(toQuery(params)),
    getIotDeviceData: async (id) => (await spi.get(id)) ?? emptyDeviceDataRecord(id),
    listIotDeviceDataByCondition: async (data?: EntityInput) => {
      const query = toQuery(data)
      if (spi.list) return [...(await spi.list(query))]
      return (await spi.page({ ...query, pageNo: 1, pageSize: MAX_PAGE_SIZE })).list
    }
  }
  if (subscribe) service.subscribe = subscribe
  return service
}
