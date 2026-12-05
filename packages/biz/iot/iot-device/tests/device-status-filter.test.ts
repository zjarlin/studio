/**
 * 独立形态（`LocalIotDeviceService`）的 `deviceStatus` 筛选。
 *
 * 页面把连接状态下拉的值放进 `deviceQuery()` 的 `deviceStatus`，独立形态没有后端，
 * 必须由它自己按同一键过滤。写成「忽略未知键」不会报错 —— 症状是下拉切了状态，
 * 列表却仍然返回该产品下的全部设备，而浏览器验收只断言了行数时也看不出来。
 *
 * 这里直接走服务入口（而不是纯函数），因为要钉的正是「请求参数 → 行集合」这一跳。
 * 文件放在 `tests/` 下、扩展名 `.ts`：它 import 的是 TS 源，`node --test` 的
 * `.mjs` glob 不该把它拉进来（Node 的 strip-only 模式不支持参数属性）。
 */
import { expect, test } from 'bun:test'
import { LocalIotDeviceService } from '../standalone/service.ts'
import { createMemoryStore, type IotDeviceSnapshot } from '../standalone/store.ts'

const SNAPSHOT: IotDeviceSnapshot = {
  sequence: 10,
  productCategories: [{ id: '1', name: '电力采集' }],
  deviceCategories: [{ id: '11', name: '配电柜' }],
  products: [{ id: '21', name: '演示产品', categoryId: '1' }],
  devices: [
    { id: '31', name: '在线设备', productId: '21', status: 1, deviceStatus: 'ONLINE', categoryIds: ['11'] },
    { id: '32', name: '心跳丢失设备', productId: '21', status: 1, deviceStatus: 'HEARTBEAT_LOST', categoryIds: ['11'] },
    { id: '33', name: '历史小写设备', productId: '21', status: 1, deviceStatus: 'online', categoryIds: ['11'] },
    { id: '34', name: '无状态设备', productId: '21', status: 1, categoryIds: ['11'] },
    { id: '35', name: '别的产品', productId: '22', status: 1, deviceStatus: 'ONLINE', categoryIds: ['11'] }
  ]
}

async function serviceOf(): Promise<LocalIotDeviceService> {
  const service = new LocalIotDeviceService(createMemoryStore(structuredClone(SNAPSHOT)))
  await service.load()
  return service
}

function idsOf(page: { list: readonly Record<string, unknown>[] }): string[] {
  return page.list.map((row) => String(row.id))
}

test('未传状态时返回该产品下的全部设备', async () => {
  const service = await serviceOf()
  const page = await service.getIotDevicePage({ productId: '21', pageNo: 1, pageSize: 10 })
  expect(page.total).toBe(4)
  expect(new Set(idsOf(page))).toEqual(new Set(['31', '32', '33', '34']))
})

test('`ONLINE` 精确匹配，不把历史小写 `online` 一起带出来', async () => {
  const service = await serviceOf()
  const page = await service.getIotDevicePage({ productId: '21', deviceStatus: 'ONLINE', pageNo: 1, pageSize: 10 })
  expect(idsOf(page)).toEqual(['31'])
})

test('历史小写值也能按原样筛到（页面不列它，接口仍保持一致语义）', async () => {
  const service = await serviceOf()
  const page = await service.getIotDevicePage({ productId: '21', deviceStatus: 'online', pageNo: 1, pageSize: 10 })
  expect(idsOf(page)).toEqual(['33'])
})

test('状态与产品、分类、关键词是「同时生效」，不是互相覆盖', async () => {
  const service = await serviceOf()
  const page = await service.getIotDevicePage({
    productId: '21',
    categoryId: '11',
    deviceName: '心跳',
    deviceStatus: 'HEARTBEAT_LOST',
    pageNo: 1,
    pageSize: 10
  })
  expect(idsOf(page)).toEqual(['32'])
  expect(page.total).toBe(1)
})

test('未知状态返回空页，不回退成全表', async () => {
  const service = await serviceOf()
  const page = await service.getIotDevicePage({ productId: '21', deviceStatus: 'UNKNOWN', pageNo: 1, pageSize: 10 })
  expect(page.list).toEqual([])
  expect(page.total).toBe(0)
})

test('启用状态 `status` 的既有语义不受影响', async () => {
  const service = await serviceOf()
  const page = await service.getIotDevicePage({ productId: '21', status: 1, pageNo: 1, pageSize: 10 })
  expect(page.total).toBe(4)
})
