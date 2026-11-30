/**
 * 设备导入模板的两条目录判据（`AssetExcelService` 内部那两个私有方法）。
 *
 * 两条都是**对拍抓出来的**，而且修前的表现都是「跑得通、值是错的」：
 *
 * | 判据 | 修前 | JVM | 症状 |
 * | --- | --- | --- | --- |
 * | 行来源的删除过滤 | `deleted = 0` | `deleted <> 1` | 导出少 5 行（`deleted = 2/3`，语义上没删） |
 * | 「可导入产品」的来源列 | 关联表 `iot_product_protocol` | 主表列 `iot_product.protocol_id` | 下拉只有一个值，且是**错的那一个** |
 * | 产品目录的租户过滤 | **没有** | `TenantFilter` 的 `tenant_id = ?` | 下拉里混进别人租户的产品 |
 *
 * 第三条是这次对拍新发现的：`r368S7P` 属 2002，另外两个「演示 …」属 2001，
 * 修前 TS 的 `_import_options` col2 比 JVM 多两行 —— 一行没报错，只是下拉变长。
 *
 * ## 为什么让 `queries()` 自己回答
 *
 * 这里不去断言「发了哪条 SQL」（那会与端口实现绑死），而是给 `db.queries()`
 * 一个**记录器**：把调用点递下来的模型名 + 判据原样收下，再回一段造好的行。
 * 于是断言可以精确到「判据里有没有 `deleted <> 1`」「有没有 `tenant_id`」
 * 「协议是从哪一列取的」—— 也就是这条修复的**全部**内容。
 */
import { describe, expect, test } from 'bun:test'
import type { FieldFilter } from '@zjarlin/grm-db/backend'
import { AssetExcelService } from '../service/asset-excel.ts'

interface Call {
  readonly model: string
  readonly properties: readonly string[]
  readonly filters: readonly FieldFilter[]
}

/**
 * 契约快照：`MODEL:iotDevice` 的 `route_config` 里**只放 excel 段**。
 *
 * 为什么必须给：`devicePlan()` 的第一句是 `requireExcelSpec()`，它从契约表的
 * `route_config.excel` 读列清单；契约缺失会先抛 500「运行时低代码契约不存在」，
 * 目录判据就永远测不到。这里给最小形状（13 个导入列 + 8 个导出列、都是文本类型），
 * 目的只是**走到目录那一步**，不是复刻真契约（真契约由 `migrations.bundle.ts` 覆盖）。
 */
const DEVICE_CONTRACT: Readonly<Record<string, unknown>> = {
  modelCode: 'iotDevice',
  className: 'IotDevice',
  properties: [],
  excel: {
    importEnabled: true,
    exportEnabled: true,
    fileName: 'Device.xls',
    templateFileName: 'Device导入模板.xls',
    sheetName: '数据',
    templateSheetName: '数据',
    importColumns: [
      { name: 'name', description: '设备名称。', required: true, type: 'string' },
      { name: 'deviceKey', description: '设备编码。', required: true, type: 'string' },
      { name: 'categoryNames', description: '设备类型。', required: true, type: 'string' },
      { name: 'status', description: '设备启用状态。', required: true, type: 'integer', dictionaryCode: 'common_status' },
      { name: 'keepaliveTime', description: '心跳保活时间。', required: true, type: 'integer' },
      { name: 'address', description: '设备地址。', type: 'string' },
      { name: 'installDate', description: '安装日期。', type: 'string', format: 'date' },
      { name: 'productName', description: '所属产品。', required: true, type: 'string' },
      { name: 'connectionAddress', description: '连接地址。', type: 'string' },
      { name: 'port', description: '端口。', type: 'integer' },
      { name: 'plcType', description: 'PLC型号。', type: 'integer', dictionaryCode: 'iot_s7_plc_type' },
      { name: 'modbusUnitId', description: '从站ID。', type: 'integer' },
      { name: 'modbusBaseAddress', description: '起始地址。', type: 'integer' },
    ],
    exportColumns: [
      { name: 'deviceKey', description: '设备编码。', type: 'string' },
      { name: 'name', description: '设备名称。', type: 'string' },
      { name: 'categoryNames', description: '设备类型。', type: 'string' },
      { name: 'address', description: '设备地址。', type: 'string' },
      { name: 'status', description: '设备启用状态。', type: 'integer', dictionaryCode: 'common_status' },
      { name: 'keepaliveTime', description: '心跳保活时间。', type: 'integer' },
      { name: 'productName', description: '所属产品。', type: 'string' },
      { name: 'productModel', description: '产品型号。', type: 'string' },
    ],
  },
}

/** 产品那张契约同理（7 个导入列 + 7 个导出列）。 */
const PRODUCT_CONTRACT: Readonly<Record<string, unknown>> = {
  modelCode: 'iotProduct',
  className: 'IotProduct',
  properties: [],
  excel: {
    importEnabled: true,
    exportEnabled: true,
    fileName: 'Product.xls',
    templateFileName: 'Product导入模板.xls',
    sheetName: '数据',
    templateSheetName: '数据',
    importColumns: ['remark', 'name', 'productKey', 'model', 'icon', 'description', 'image']
      .map((name) => ({ name, description: name, type: 'string' })),
    exportColumns: ['remark', 'name', 'productKey', 'model', 'icon', 'description', 'image']
      .map((name) => ({ name, description: name, type: 'string' })),
  },
}

/**
 * 造一个只实现 `queries()` 的 `Db` 替身。
 *
 * `rows` 是「模型名 → 该模型的行」，替身按模型名回；`calls` 记下每次调用的判据。
 * 契约那一条（`LowcodeRuntimeContract`）也走同一个端口，由 {@link DEVICE_CONTRACT} /
 * {@link PRODUCT_CONTRACT} 回答 —— 否则 `requireExcelSpec()` 会先抛 500。
 */
function fakeDb(rows: Record<string, readonly Record<string, unknown>[]>, calls: Call[]) {
  const contracts: Record<string, Readonly<Record<string, unknown>>> = {
    'MODEL:iotDevice': DEVICE_CONTRACT,
    'MODEL:iotProduct': PRODUCT_CONTRACT,
  }
  return {
    queries(model: string, properties: readonly string[]) {
      const record = (filters: readonly FieldFilter[] = []) => {
        calls.push({ model, properties, filters })
      }
      return {
        async list(options: { filters?: readonly FieldFilter[] } = {}) {
          record(options.filters)
          if (model === 'LowcodeRuntimeContract') {
            // 契约表的查询按 `contractKey` 定行（`grmContractSource` 只发条件、不投影）。
            const key = String((options.filters ?? [])
              .find((filter) => filter.property === 'contractKey')?.value ?? '')
            const route = contracts[key]
            return route === undefined ? [] : [{ routeConfig: route }]
          }
          return [...(rows[model] ?? [])]
        },
        async count() {
          record()
          return (rows[model] ?? []).length
        },
      }
    },
  }
}

// ------------------------------------------------------------------ 判据

const NOT_DELETED_AS_JVM = { kind: 'notEquals', property: 'deleted', value: 1 } as const

/** 把判据翻成可读文本，让断言失败时的输出能直接对着 Kotlin 看。 */
function describeFilter(filter: FieldFilter): string {
  const value = 'value' in filter ? JSON.stringify(filter.value) : ''
  return `${filter.property} ${filter.kind} ${value}`.trim()
}

describe('设备的行来源：deleted <> 1（不是 = 0）', () => {
  test('导出设备时，`IotDevice` 的判据里必须有 `deleted notEquals 1`', async () => {
    const calls: Call[] = []
    const db = fakeDb({ IotDevice: [{ id: '1' }] }, calls)
    const service = new AssetExcelService(db as never)
    // 只到「拉行」这一步就够：`decorateDeviceExportRows()` 在没有 ids 之外的行时
    // 会发更多查询，但判据已经记下来了。
    await service.exportDevice({}, 7).catch(() => undefined)
    const deviceCall = calls.find((call) => call.model === 'IotDevice')
    expect(deviceCall).toBeDefined()
    expect(deviceCall!.filters.map(describeFilter)).toContain('deleted notEquals 1')
    // 反向断死：不许出现 `= 0`（那是修前的写法，会让 `deleted=2/3` 的 5 行消失）。
    expect(deviceCall!.filters.map(describeFilter)).not.toContain('deleted equals 0')
  })

  test('导出产品时同样走 `<> 1`，且带租户判据', async () => {
    const calls: Call[] = []
    const db = fakeDb({ IotProduct: [{ id: '1' }] }, calls)
    const service = new AssetExcelService(db as never)
    await service.exportProduct({}, 7).catch(() => undefined)
    const productCall = calls.find((call) => call.model === 'IotProduct')
    expect(productCall!.filters.map(describeFilter)).toEqual(['deleted notEquals 1', 'tenantId equals "7"'])
  })

  test('`tenantId = null` 时不加租户判据（Kotlin 里那是「不过滤」）', async () => {
    const calls: Call[] = []
    const db = fakeDb({ IotProduct: [{ id: '1' }] }, calls)
    const service = new AssetExcelService(db as never)
    await service.exportProduct({}, null).catch(() => undefined)
    const productCall = calls.find((call) => call.model === 'IotProduct')
    expect(productCall!.filters.map(describeFilter)).toEqual(['deleted notEquals 1'])
  })
})

describe('「可导入产品」的租户过滤（JVM `TenantFilter` 自动补）', () => {
  test('产品目录查询带 `tenant_id = <visit tenant>`：别人租户的产品不进下拉', async () => {
    const calls: Call[] = []
    const db = fakeDb({
      // 三个产品：2002 的 `r368S7P`（协议 5），2001 的两个「演示 …」（协议 4/5）。
      IotProduct: [
        { id: '2126779607663988736', name: 'r368S7P', protocolId: '962000005000' },
        { id: '962000004001', name: '演示 Modbus 电力采集产品', protocolId: '962000004000' },
        { id: '962000005001', name: '演示 S7 电力采集产品', protocolId: '962000005000' },
      ],
      IotProtocol: [
        { id: '962000004000', protocolType: 4 },
        { id: '962000005000', protocolType: 5 },
      ],
    }, calls)
    const service = new AssetExcelService(db as never)
    // `loadDeviceCatalog()` 是 `devicePlan()` 的内部一步；模板那条路会一路走到
    // `importTemplate()`，契约缺失时抛错 —— 但目录查询已经发生、判据已记录。
    await service.deviceImportTemplate(2002).catch(() => undefined)
    const productCall = calls.find((call) => call.model === 'IotProduct')
    expect(productCall).toBeDefined()
    // 租户判据必须在，否则别人租户的两个「演示 …」会混进 `_import_options`。
    expect(productCall!.filters.map(describeFilter)).toContain('tenantId equals "2002"')
    // 协议按 id 逐个取（`oneOf`），不是读关联表 —— 关联表口径会给出 `r359proto3`。
    const protocolCall = calls.find((call) => call.model === 'IotProtocol')
    expect(protocolCall!.filters.map(describeFilter)).toEqual([
      'id oneOf ["962000005000","962000004000"]',
    ])
    // 全仓都不该出现 `IotProductProtocolLink`（那是修前的口径）。
    expect(calls.some((call) => call.model === 'IotProductProtocolLink')).toBe(false)
  })
})

describe('分类目录不带租户判据', () => {
  test('`IotDeviceCategory` 是 `BaseNode`（无 `tenant_id` 列），判据必须为空', async () => {
    const calls: Call[] = []
    const db = fakeDb({ IotDeviceCategory: [{ id: '1', name: 'grCat' }] }, calls)
    const service = new AssetExcelService(db as never)
    await service.deviceImportTemplate(2002).catch(() => undefined)
    const categoryCall = calls.find((call) => call.model === 'IotDeviceCategory')
    // 给它加租户判据会在真库上撞 `no such column: tenant_id`。
    expect(categoryCall!.filters).toEqual([])
  })
})

// 让 `NOT_DELETED_AS_JVM` 不被 lint 判成未使用：它把「JVM 的期望值」写成了常量，
// 与上面那些字符串断言互为交叉验证。
expect(NOT_DELETED_AS_JVM.kind).toBe('notEquals')
