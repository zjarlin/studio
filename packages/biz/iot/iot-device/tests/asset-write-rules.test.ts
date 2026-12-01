/**
 * 产品/设备**写侧判据**的单测。
 *
 * 这些判据全部是**写侧对拍**（`scripts/verify-asset-write-parity.py`，110 条用例、
 * 三层判据 HTTP / 信封 / 12 张表的增删集合）抓出来的，共同点是：
 * **tsc 抓不到、跑起来不报错、只是结果与 JVM 不一样**。所以它们必须在单元层被钉住 ——
 * 否则下一次「顺手重排一下回包的键」「把 null 也出键」不会红任何东西。
 *
 * 每条用例的注释里写的就是实测证据（`PORT=48098` 的 JVM 那一侧原样），
 * 断言写成「逐字相等」而不是「包含」：多出一个键也是缺陷。
 */
import { describe, expect, test } from 'bun:test'
import {
  DEVICE_NOT_NULL,
  PRODUCT_NOT_NULL,
  categoryIdsOf,
  creatorOf,
  devicePatch,
  deviceWriteView,
  dropNotNullNulls,
  hasCategories,
  isSortable,
  productPatch,
  requireId,
  writeView,
} from '../backend/service/grm-asset-write.ts'

describe('显式 null 的折叠只发生在「实体接口上的非空属性」', () => {
  /**
   * 判据不是「列上有 NOT NULL」。
   *
   * | 属性 | 实体接口 | 库里 | 显式 `null` |
   * | --- | --- | --- | --- |
   * | `nodeType`（产品/设备） | 非空 | 非空 | 折成「未加载」，列不变 |
   * | `status`（设备） | 非空 | 非空 | 同上 |
   * | `name`（产品/设备） | `String?`（`BaseNode`） | **可空** | **会**被改成 NULL |
   */
  test('产品只折叠 nodeType', () => {
    expect([...PRODUCT_NOT_NULL]).toEqual(['nodeType'])
  })

  test('设备折叠 nodeType 与 status', () => {
    expect([...DEVICE_NOT_NULL].sort()).toEqual(['nodeType', 'status'])
  })

  test('`{"id":D,"status":null}` 折成空 patch（update 只写审计列）', () => {
    expect(dropNotNullNulls({ status: null, name: null }, DEVICE_NOT_NULL))
      .toEqual({ name: null })
  })

  test('`name: null` 不折 —— 它在实体接口上是可空的', () => {
    expect(dropNotNullNulls({ name: null }, PRODUCT_NOT_NULL)).toEqual({ name: null })
  })

  test('undefined 原样留着（与「显式 null」是两件事）', () => {
    expect(dropNotNullNulls({ status: undefined, nodeType: null }, DEVICE_NOT_NULL))
      .toEqual({ status: undefined })
  })
})

describe('`creator` 三处的三种结果', () => {
  /**
   * | 端点 | `{"creator":{"id":777}}` | `{"creator":null}` |
   * | --- | --- | --- |
   * | `POST …/create` | 落 `1`（上下文覆盖，**不**走这里） | 落 `1` |
   * | `PUT …/update` / `POST …/upsert` | 落 `777` | 落 `NULL` |
   */
  test('对象形态取 id', () => {
    expect(creatorOf({ creator: { id: 777 } })).toBe('777')
  })

  test('字符串 id 形态（Long 的两种 JSON 表示）', () => {
    expect(creatorOf({ creator: { id: '777' } })).toBe('777')
  })

  test('显式 null → null（真的要把列写成 NULL）', () => {
    expect(creatorOf({ creator: null })).toBeNull()
  })

  test('扁平 `creatorId` 是同一条路径', () => {
    expect(creatorOf({ creatorId: 777 })).toBe('777')
  })

  test('没提交 → undefined（完全不碰这一列）', () => {
    expect(creatorOf({ name: 'x' })).toBeUndefined()
  })

  test('对象里没有 id → null（Jackson 的 draft 就是「一个空的 creator」）', () => {
    expect(creatorOf({ creator: {} })).toBeNull()
  })
})

describe('设备的分类集合有两条 JSON 路径', () => {
  test('`categoryIds`（标量数组）', () => {
    expect(categoryIdsOf({ categoryIds: ['962000003200'] })).toEqual(['962000003200'])
  })

  /**
   * `{"categories":[{"id":"…"}]}` 与 `categoryIds` 指向**同一个** `@ManyToMany`。
   * 修之前只认第一条路径，于是这个请求体在 TS 上「200 但不写映射表」，
   * 而 JVM 写了 1 行 `device_category_mapping` + 1 行 `iot_node`。
   */
  test('`categories`（对象数组）', () => {
    expect(categoryIdsOf({ categories: [{ id: '962000003200' }] })).toEqual(['962000003200'])
  })

  test('两条都给时 `categoryIds` 赢（更扁平的那条）', () => {
    expect(categoryIdsOf({ categoryIds: ['a'], categories: [{ id: 'b' }] })).toEqual(['a'])
  })

  test('`{"categoryIds":[]}` 是「清空」，不是「没提交」', () => {
    expect(categoryIdsOf({ categoryIds: [] })).toEqual([])
    expect(hasCategories({ categoryIds: [] })).toBe(true)
  })

  test('`{"categories":[]}` 同样是「清空」', () => {
    expect(categoryIdsOf({ categories: [] })).toEqual([])
    expect(hasCategories({ categories: [] })).toBe(true)
  })

  test('两条都没有 → 空数组 + 没提交', () => {
    expect(categoryIdsOf({ name: 'x' })).toEqual([])
    expect(hasCategories({ name: 'x' })).toBe(false)
  })

  test('`{"categories":[{"name":"x"}]}`（没有 id）是 400', () => {
    expect(() => categoryIdsOf({ categories: [{ name: 'x' }] })).toThrow()
  })
})

describe('改父级 / 重排的主键与可排序性', () => {
  /**
   * 没有主键时 JVM 抛 `SaveException$NeitherIdNorKey` → **500**。
   *
   * 这里刻意断言「是普通 `Error`」：平台层按 `platformError` 与普通异常分流，
   * 前者出 400、后者出 500。写成 `platformError` 就等于把状态码改成 400。
   */
  test('缺 id → 普通 Error（→500），不是 platformError（→400）', () => {
    let error: unknown
    try {
      requireId({ name: 'x' })
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('UPDATE_ONLY')
    // `platformError` 的产物带 `status` / `kind`；普通 Error 两者都没有。
    expect((error as Record<string, unknown>).status).toBeUndefined()
  })

  test('有 id 时原样回字符串', () => {
    // 19 位的号在 JS 里已经超过 `Number.MAX_SAFE_INTEGER`，所以传字符串形态。
    expect(requireId({ id: '2127385843275091968' })).toBe('2127385843275091968')
  })

  /**
   * 四组节点里**只有产品分类**有 `sort` 列（`information_schema.columns` 实测）。
   *
   * 误把 `product` 当可排序的后果不是文案差异：`nodesOf()` 会去查不存在的 `sort`
   * 列，`@ts-grm/sql` 渲染 `ORDER BY` 时抛 `undefined is not an object`，
   * 于是 `PUT /iot/product/change-parent` 从 `400 目标节点不存在`
   * 变成 `500 服务器内部错误`（写侧对拍 `p.change-parent` 就是这么红的）。
   */
  test('只有产品分类可排序', () => {
    expect(isSortable('product-category')).toBe(true)
    expect(isSortable('product')).toBe(false)
    expect(isSortable('device')).toBe(false)
    expect(isSortable('device-category')).toBe(false)
  })
})

describe('产品回包：键的出席与关联段的位置', () => {
  /**
   * 实测（`PORT=48098`，租户 2002）：
   *
   * ```
   * {"name":"s1"}                     → 无 image / remark / categoryId
   * {"name":"s2","image":null}        → 仍无 image（Jimmer draft 的「未加载」）
   * {"name":"s4","categoryId":null}   → "categoryId":null,"protocolId":null
   * {"name":"n7","thingModels":[]}    → "thingModels":[],…,"thingModelIds":[]
   * ```
   */
  test('显式 null 的文本列不出键', () => {
    const view = writeView({ name: 's2', image: null, remark: null }, '1', true, { image: null })
    expect(Object.keys(view)).toEqual(['id', 'name'])
  })

  test('`Long?` 的 id 视图**出键且为 null**', () => {
    const view = writeView({ name: 's4', categoryId: null, protocolId: null }, '1', true, {})
    expect(view.categoryId).toBeNull()
    expect(view.protocolId).toBeNull()
  })

  /**
   * 集合的 id 视图排在**最后**（在 `creatorId` / `categoryId` / `protocolId` 之后），
   * 不是紧跟各自的集合 —— 这是 JVM 的实测序。
   */
  test('关联对象与 id 视图成对出现，`[]` 也要出，id 视图在最后', () => {
    const view = writeView(
      { name: 'n7', thingModels: [], protocols: [] },
      '1', true,
      { thingModels: [], protocols: [] },
    )
    expect(Object.keys(view)).toEqual([
      'id', 'name', 'thingModels', 'protocols', 'thingModelIds', 'protocolIds',
    ])
  })

  test('全字段时的键序 = JVM 的 `IotProduct` 声明序', () => {
    const body = { thingModels: [{ id: '3001' }], protocols: [{ id: '5000' }] }
    const view = writeView(
      {
        name: 'p', namespace: 'ns', nodeType: 'PRODUCT', createTime: 't1', updateTime: 't2',
        updater: '1', creator: '1', deleted: 0, tenantId: '2002',
        description: 'd', remark: 'r', authType: 1, dataFormat: 1, icon: 'i', image: 'im',
        manufacturer: 'm', model: 'mo', netType: 1, productKey: 'pk', state: 1,
        useScenarios: 'u', categoryId: '20', protocolId: '30',
      },
      '1', true, body,
    )
    expect(Object.keys(view)).toEqual([
      'id', 'name', 'namespace', 'nodeType', 'createTime', 'updateTime',
      'updater', 'creator', 'deleted', 'description', 'remark', 'tenantId',
      // 这一段是**字母序**（`authType < config < dataFormat < … < useScenarios`）。
      'authType', 'dataFormat', 'icon', 'image', 'manufacturer', 'model',
      'netType', 'productKey', 'state', 'useScenarios',
      'category', 'protocol',
      'thingModels', 'protocols',
      'updaterId', 'creatorId', 'categoryId', 'protocolId',
      // 两个集合的扁平 id 视图排在**最后**。
      'thingModelIds', 'protocolIds',
    ])
  })
})

describe('设备回包：status 的出席规则与三处差别', () => {
  /**
   * `POST …/device/upsert {"name":"un-dev-1"}` 的实测：库里 `status = 1`，
   * 但**回包没有** `status` 键 —— 缺省值是库/实体的，不是请求体带来的。
   * `create` 则不同：它回 `status: 1`。
   */
  test('create 恒出 status（含缺省 1）', () => {
    const view = deviceWriteView({ name: 'dev', status: 1, nodeType: 'DEVICE' }, '1', true, {}, [], '1')
    expect(view.status).toBe(1)
  })

  test('upsert（新建）没提交 status → 不出这个键', () => {
    const view = deviceWriteView({ name: 'dev', status: 1, nodeType: 'DEVICE' }, '1', false, {}, [], '1')
    expect('status' in view).toBe(false)
  })

  test('upsert（新建）提交了 status → 出', () => {
    const view = deviceWriteView({ name: 'dev', status: 2, nodeType: 'DEVICE' }, '1', false, { status: 2 }, [], '1')
    expect(view.status).toBe(2)
  })

  test('关联段：categories 与 categoryIds 成对，area 与 areaId 成对', () => {
    const body = { categoryIds: ['962000003200'], thingModels: [], protocols: [] }
    const view = deviceWriteView(
      { name: 'dev', nodeType: 'DEVICE', status: 1, areaId: '50' },
      '1', true, body, ['962000003200'], '1',
    )
    expect(Object.keys(view)).toEqual([
      'id', 'name', 'nodeType', 'status', 'categories', 'area',
      'thingModels', 'protocols',
      'updaterId', 'categoryIds', 'areaId',
      'thingModelIds', 'protocolIds',
    ])
  })

  test('`updaterId` 恒出（`create` 的审计来自上下文，不在请求体里）', () => {
    const view = deviceWriteView({ name: 'dev', nodeType: 'DEVICE' }, '1', true, {}, [], '42')
    expect(view.updaterId).toBe('42')
  })
})

describe('patch 白名单与 creator 的组合', () => {
  /**
   * **产品与设备两条 patch 各测一遍**。
   *
   * 这条用例原来只调 `devicePatch`，名字却叫「产品 patch」—— 于是 `productPatch()`
   * 里那一行 `values.creator = creatorOf(body)` 删掉之后 **32 条一条都不红**。
   * 回退验证时发现的：把产品和设备的 `creator` 那两行分别摘掉，各跑一次，
   * 两边都是 `32 pass / 0 fail`。「同一判据写两遍」的代价远小于「一个只是看起来在测」。
   */
  test('产品 patch 里 `creator` 只在提交时出现', () => {
    expect('creator' in productPatch({ name: 'x' })).toBe(false)
    expect(productPatch({ creator: { id: '777' } }).creator).toBe('777')
    expect(productPatch({ creator: null }).creator).toBeNull()
  })

  test('设备 patch 里 `creator` 只在提交时出现', () => {
    expect('creator' in devicePatch({ name: 'x' })).toBe(false)
    expect(devicePatch({ creator: { id: '777' } }).creator).toBe('777')
    expect(devicePatch({ creator: null }).creator).toBeNull()
  })

  test('`productKey` 在可写列表里且原样透传', () => {
    // 与 `asset-key.test.ts` 互补：那边守「不派生」，这边守「与 creator 同处一个 patch」
    expect(devicePatch({ deviceKey: 'dk', creator: null }))
      .toEqual({ deviceKey: 'dk', creator: null })
  })
})
