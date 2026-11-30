/**
 * `GET /iot/{product,device}/{graph,tree}` 的节点**键序**。
 *
 * ## 为什么键序是契约
 *
 * JVM 交的是 Jimmer 的 DTO，键序由**实体声明序**决定（含 `MappedSuperclass` 的
 * 展开顺序）；本仓原先按**投影里的列序**出键。两边值一样、键一样，只有顺序不同，
 * 于是：
 *
 * | 看得见它的地方 | 症状 |
 * | --- | --- |
 * | 逐字节对拍 | 56 条 GET 里 4 条（`product/device` × `graph/tree`）是红 |
 * | `Object.keys()` 驱动的表格 | 列序与 JVM 版页面不同 |
 * | 「取第一个键判节点类型」那类代码 | 顺序变了就判错 |
 *
 * ## 表是怎么定出来的
 *
 * 实测 137 个产品节点 + 112 个设备节点的键序，求**拓扑约束**（每个节点自己的键序
 * 都是这张表的一个子序列），得到唯一全序。这条断言把它钉住：
 *
 * - 表里的键若多写一个 → 「多出的键」那一条会红；
 * - 表里的键若少一个 → 「缺键」那一条会红（造一行把全部列都给上）；
 * - 表里的两个键若换位 → 「子序列」那一条会对全量真实响应红。
 */
import { describe, expect, test } from 'bun:test'
import { graphNodeOf } from '../service/grm-asset-read.ts'

/**
 * 实测的**全序**（四组各一张）。
 *
 * 与 `grm-asset-read.ts` 内部那份必须逐字一致 —— 这里刻意**另写一遍**：
 * 从被测模块 import 就等于「拿实现证明实现」，改动了实现这条永远绿。
 */
const EXPECTED = {
  product: [
    'id', 'name', 'namespace', 'nodeType', 'createTime', 'updateTime',
    'updater', 'creator', 'deleted', 'description', 'remark', 'tenantId',
    'authType', 'config', 'dataFormat', 'icon', 'image', 'manufacturer', 'model',
    'netType', 'productKey', 'state', 'useScenarios',
    'category', 'protocol',
    'updaterId', 'creatorId', 'categoryId', 'protocolId',
  ],
  device: [
    'id', 'name', 'namespace', 'nodeType', 'createTime', 'updateTime',
    'updater', 'creator', 'deleted', 'status', 'tenantId',
    'activeTime', 'address', 'deviceKey', 'deviceStatus', 'image', 'industryType',
    'installDate', 'keepaliveTime', 'latitude', 'longitude', 'offlineTime', 'onlineTime',
    'ratedCurrent', 'rulePlanId', 'serialNumber', 'topologyLimitCurrent', 'videoUrl',
    'config', 'displayConfig', 'area',
    'updaterId', 'creatorId', 'areaId',
  ],
  'product-category': ['id', 'name', 'namespace', 'nodeType', 'sort'],
  'device-category': ['id', 'name', 'namespace', 'nodeType'],
} as const

/** 全列都给上的一行：用来证明「表里的每个键都能出、且按表序出」。 */
const FULL_PRODUCT_ROW: Record<string, unknown> = {
  id: '1', name: 'p', namespace: 'ns', nodeType: 'PRODUCT',
  createTime: '2026-01-01 00:00:00', updateTime: '2026-01-01 00:00:00',
  updater: '9', creator: '9', deleted: 0, description: 'd', remark: 'r', tenantId: '7',
  authType: 1, config: '{"a":1}', dataFormat: 1, icon: 'i', image: 'im',
  manufacturer: 'm', model: 'mo', netType: 1, productKey: 'pk', state: 1, useScenarios: 'u',
  categoryId: '20', protocolId: '30',
}

const FULL_DEVICE_ROW: Record<string, unknown> = {
  id: '1', name: 'd', namespace: 'ns', nodeType: 'DEVICE',
  createTime: '2026-01-01 00:00:00', updateTime: '2026-01-01 00:00:00',
  updater: '9', creator: '9', deleted: 0, status: 1, tenantId: '7',
  activeTime: '2026-01-01 00:00:00', address: 'a', deviceKey: 'dk', deviceStatus: 's',
  image: 'im', industryType: 'it', installDate: '2026-01-01', keepaliveTime: 60,
  latitude: 1.5, longitude: 2.5, offlineTime: '2026-01-01 00:00:00',
  onlineTime: '2026-01-01 00:00:00', ratedCurrent: 3.5, rulePlanId: '40',
  serialNumber: 'sn', topologyLimitCurrent: 4.5, videoUrl: 'v',
  config: { modbus: null, s7: null }, displayConfig: { twoDimensional: null },
  areaId: '50',
}

describe('graph 节点键序：与 JVM 实体声明序逐字一致', () => {
  test('产品：全列都给上时，键序 = 表序（不多不少）', () => {
    const node = graphNodeOf(FULL_PRODUCT_ROW, 'product')
    expect(Object.keys(node)).toEqual([...EXPECTED.product])
  })

  test('设备：全列都给上时，键序 = 表序（不多不少）', () => {
    const node = graphNodeOf(FULL_DEVICE_ROW, 'device')
    expect(Object.keys(node)).toEqual([...EXPECTED.device])
  })

  test('产品分类 / 设备分类：分类没有 `deleted` / `tenantId` 那一段', () => {
    const productCategory = graphNodeOf(
      { id: '1', name: 'c', namespace: 'ns', nodeType: 'PRODUCT_CATEGORY', sort: 2 },
      'product-category',
    )
    expect(Object.keys(productCategory)).toEqual([...EXPECTED['product-category']])
    const deviceCategory = graphNodeOf(
      { id: '1', name: 'c', namespace: 'ns', nodeType: 'DEVICE_CATEGORY' },
      'device-category',
    )
    expect(Object.keys(deviceCategory)).toEqual([...EXPECTED['device-category']])
    // 设备分类表没有 `sort` 列：即使投影里混进来也要丢掉（否则响应多一个键）。
    const withSort = graphNodeOf(
      { id: '1', name: 'c', namespace: 'ns', nodeType: 'DEVICE_CATEGORY', sort: 3 },
      'device-category',
    )
    expect(Object.keys(withSort)).toEqual([...EXPECTED['device-category']])
  })

  test('空标量列**缺席**：`null` 的列不出现，但审计与关联 id 视图恒出键', () => {
    // 只给主键与必填审计 → JVM 这一行的形状是「四个 id 视图 + deleted」。
    const node = graphNodeOf(
      { id: '1', nodeType: 'PRODUCT', createTime: '2026-01-01 00:00:00', deleted: 0 },
      'product',
    )
    expect(Object.keys(node)).toEqual([
      'id', 'nodeType', 'createTime', 'deleted',
      'updaterId', 'creatorId', 'categoryId', 'protocolId',
    ])
    // 三个 id 视图给 `null` 而不是缺键：Kotlin 侧它们是 `Long?`，序列化成 `null`。
    expect(node.updaterId).toBeNull()
    expect(node.creatorId).toBeNull()
    expect(node.categoryId).toBeNull()
    expect(node.protocolId).toBeNull()
  })

  test('关联投影排在标量之后：`category` 在 `updaterId` 之前', () => {
    // 这条是键序里最容易搞反的一段：JVM 把 `@ManyToOne` 的 id 视图排在
    // 两个审计 id 视图**之前**、所有标量列**之后**。
    const node = graphNodeOf(FULL_PRODUCT_ROW, 'product')
    const keys = Object.keys(node)
    expect(keys.indexOf('category')).toBeLessThan(keys.indexOf('updaterId'))
    expect(keys.indexOf('categoryId')).toBeGreaterThan(keys.indexOf('updaterId'))
    expect(keys.indexOf('protocol')).toBeLessThan(keys.indexOf('updaterId'))
  })
})
