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
import type { FieldFilter } from '@zjarlin/tgm-ext/backend'
import { readCfb, readWorkbookSheet, workbookStreamOf } from '@zjarlin/system-api/backend'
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
    // 真契约里 `MODEL:iotDevice` 是 `customExport = true` + `customImport = true`
    // （`R__lowcode_runtime_contract_lib_biz_iot.sql` 逐字）。导出的**行**由
    // `projectDeviceRow` 给（8 列），不是通用投影 —— 这一位缺了的话下面「status
    // 是数字格」那条会走另一条路径，用例就测不到 `projectDeviceRow` 了。
    customExport: true,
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
    // `decorateDeviceExportRows()` 用 `selects()` 按描述符读两张没有 ts-grm 模型的
    // 边表（`IotDeviceCategoryMapping` / `IotNodeRef` …）。导出要能走到 `projectRow`，
    // 就得把这条通道也答上来：本文件里它一律回空，于是「没有分类、没有产品」——
    // 这正是断言只需要 `status` 那一列的原因。
    selects() {
      return {
        async whereIn() {
          return []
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

describe('设备导出的状态列：字典外的值仍是**数字格**', () => {
  /**
   * `projectDeviceRow` 的 `status`：进字典命中给 label（文本格），没命中**回原值**。
   *
   * 回原值时格子的类型是契约的一部分 —— JVM（POI）写的是 `NUMBER`。真库对拍里
   * 设备有 `status = 99` 一行，两侧文本都是 `99`，只有记录类型不同就算对拍不过。
   * 这一条同时也是「`dictionaryCellOf` 别退化成 `String(value)` + 回退」的守门人。
   */
  const DEVICE_STATUS_LABELSST = 0x00fd
  const DEVICE_STATUS_NUMBER = 0x0203

  /** `.xls` → `文件行号:列 → sid`（只收三种单元格记录，与写侧一一对应）。 */
  function cellTypesOf(bytes: Uint8Array): ReadonlyMap<string, number> {
    const stream = workbookStreamOf(readCfb(bytes))
    if (stream === undefined) throw new Error('CFB 里没有 Workbook 流')
    const types = new Map<string, number>()
    let offset = 0
    while (offset + 4 <= stream.length) {
      const type = stream[offset]! | (stream[offset + 1]! << 8)
      const length = stream[offset + 2]! | (stream[offset + 3]! << 8)
      if (type === 0x00fd || type === 0x0203 || type === 0x0205) {
        const row = stream[offset + 4]! | (stream[offset + 5]! << 8)
        const column = stream[offset + 6]! | (stream[offset + 7]! << 8)
        types.set(`${row}:${column}`, type)
      }
      offset += 4 + length
    }
    return types
  }

  test('字典外的 `status = 99` 写成 `NUMBER`；字典内的 `1` 写成 label 文本格', async () => {
    const calls: Call[] = []
    const db = fakeDb({
      IotDevice: [
        { id: '1', deviceKey: 'zz99', name: '字典外', status: 99 },
        { id: '2', deviceKey: 'zz1', name: '字典内', status: 1 },
      ],
      // `dictionarySnapshot()` 读的是 `status = 1` 的字典行 —— 只有 0/1 两项。
      DictData: [
        { dictType: 'common_status', value: '0', label: '关闭' },
        { dictType: 'common_status', value: '1', label: '开启' },
      ],
    }, calls)
    const service = new AssetExcelService(db as never)
    const file = await service.exportDevice({}, 7)
    const types = cellTypesOf(file.bytes)
    const content = readWorkbookSheet(file.bytes)
    // 导出列第 4 列（下标 4）是 `status`。
    const outIndex = content.rows.findIndex((row) => row.values.get(0) === 'zz99')
    const inIndex = content.rows.findIndex((row) => row.values.get(0) === 'zz1')
    expect(outIndex).toBeGreaterThanOrEqual(0)
    expect(inIndex).toBeGreaterThanOrEqual(0)
    // 文件行号比 `content.rows` 下标大 1（表头占第 0 行）。
    expect(types.get(`${outIndex + 1}:4`)).toBe(DEVICE_STATUS_NUMBER)
    expect(types.get(`${inIndex + 1}:4`)).toBe(DEVICE_STATUS_LABELSST)
    // 文本值两侧都对：`99` 是原值、`1` 是 label。
    expect(content.rows[outIndex]?.values.get(4)).toBe('99')
    expect(content.rows[inIndex]?.values.get(4)).toBe('开启')
  })
})

// 让 `NOT_DELETED_AS_JVM` 不被 lint 判成未使用：它把「JVM 的期望值」写成了常量，
// 与上面那些字符串断言互为交叉验证。
expect(NOT_DELETED_AS_JVM.kind).toBe('notEquals')
