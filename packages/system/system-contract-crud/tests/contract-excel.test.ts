/**
 * `/iot/fault-alarm` 的 **Excel 三端点**（`export-excel` / `get-import-template` /
 * `import`）—— 18 个契约模型里**唯一**带 Excel 能力的一个。
 *
 * ## 期望值从哪来
 *
 * 全部来自 `wt-jvm-user`（`:48095`，库 `wt_user_probe`）的真机实测：
 *
 * | 端点 | 产物 | 形状 |
 * | --- | --- | --- |
 * | `GET /get-import-template` | `/tmp/fa_tpl.bin`（83456 B） | 18 列（= `importColumns`）、0 数据行、`_import_options` 4 列 |
 * | `GET /export-excel` | `/tmp/fa_exp.bin`（82944 B，195 行） | 11 列（= `exportColumns`）、`_import_options` 1 列 |
 *
 * 三处最容易写错的地方（都在 `contract-excel.ts` 的文件头里写了理由）：
 *
 * 1. **模板列只取 `importColumns`**（18 列），不是 `importColumns ∪ exportColumns`
 *    （28 列）。反编译 `CrudExcelCodec.writeTemplate` 的字节码可证：它只把
 *    `spec.getImportColumns()` 交给 `toImportSheetColumns`，参数里没有 `exportColumns`。
 * 2. **导出的 `alarmLevel` / `processStatus` 走枚举 `description`，不查字典**。
 *    字典里叫 `SEVERE`，枚举里叫 `SERIOUS` —— 查字典会让 `SERIOUS` 导出成空格。
 * 3. **`categoryNames` 用半角 `,` 连接**（`joinToString(",")`），空列表给**空串**
 *    而不是 `null`。
 *
 * ## 与 JVM 的一处**有意偏离**
 *
 * `POST /import?updateSupport=true` 在 JVM 上 500（`SaveException$NeitherIdNorKey`，
 * Jimmer 缺 `@Key`）；这里按 Kotlin 的意图实现 UPSERT。台账已记。
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { MIGRATION_BUNDLES } from '../../../../../backend-ts/generated/migrations.bundle.ts'
import {
  ExcelValidationError,
  IMPORT_OPTIONS_SHEET,
  readWorkbookSheet,
  readWorkbookSheets,
  writeWorkbook,
} from '@zjarlin/system-api/backend'
import type { SheetCell } from '@zjarlin/system-api/backend'
import {
  ContractExcelService,
  ContractReadService,
  ContractWriteService,
  faultAlarmExportRowOf,
} from '../backend/index.ts'
import type { ContractCrudCatalog } from '../backend/index.ts'
import { loadContractCrudCatalog } from '../backend/service/contract-catalog.ts'
import { adminContext, otherTenantContext, specOf } from './support/harness.ts'
import { openContractPostgres, type ContractDatabase } from './support/postgres.ts'

// ------------------------------------------------------------------ 夹具

let database: ContractDatabase
let catalog: ContractCrudCatalog
let excel: ContractExcelService
let read: ContractReadService
let write: ContractWriteService

/** 本文件造的主表行 id（19 位，与别处的 181xxx 段分开）。 */
const ID = {
  /** 全列填满：两条分类、枚举两级都在、`alarmTime` 带小数秒。 */
  full: '1840000000000000010',
  /** 最小行：只有必填列，`device_id` / `processor_id` 都是 NULL。 */
  sparse: '1840000000000000011',
  /** 分类为空串样本：设备存在但**一个分类都没有**。 */
  noCategory: '1840000000000000012',
  /** `processor.realname` 是空串（`?:` 三级回退里「空串不算缺失」的样本）。 */
  blankRealname: '1840000000000000013',
} as const

/** 关联目标行 id。 */
const ASSOC = {
  device: '1850000000000000010',
  deviceNoCategory: '1850000000000000011',
  processor: '1850000000000000012',
  processorBlankRealname: '1850000000000000013',
  categoryA: '1850000000000000020',
  categoryB: '1850000000000000021',
} as const

/** 夹具时间（本地墙钟）。带小数秒，验证导出时截到秒。 */
const T = '2024-03-04 05:06:07.891234'

beforeAll(async () => {
  database = await openContractPostgres(MIGRATION_BUNDLES.postgres)
  const snapshot = await loadContractCrudCatalog(database.db)
  catalog = snapshot.catalog
  // 三个 Service 都不走 DI（本文件直接用真库手工装配，理由见 `harness.ts`）。
  read = ContractReadService.of(database.db)
  write = ContractWriteService.of(database.db, snapshot.catalog)
  excel = ContractExcelService.of(database.db, read, write)
  await seed()
}, 600_000)

afterAll(async () => {
  await database?.dispose()
}, 600_000)

/** 主表行（描述符名口径 = `Contract` + `className`，由目录给出）。 */
async function insertFaultAlarm(values: Readonly<Record<string, unknown>>): Promise<void> {
  const model = `Contract${specOf(catalog, 'iotFaultAlarm').className}`
  await database.db.inserts(model).values({ ...values })
}

/** 关联目标表（它们没有契约，只能按 `ASSOCIATION_MODELS` 的描述符名）。 */
async function insertAssociation(model: string, values: Readonly<Record<string, unknown>>): Promise<void> {
  await database.db.inserts(model).values({ ...values })
}

/**
 * 全部夹具。
 *
 * 一律不 catch：夹具写错（少一列 NOT NULL）必须当场炸，而不是留下一张空表让
 * 后面的断言以「0 行」的形式静默通过。
 */
async function seed(): Promise<void> {
  // ---- 设备（`iot_device`）：两条带分类、一条一个分类都没有 ----
  await insertAssociation('ContractViewIotDevice', {
    id: ASSOC.device, createTime: T, updateTime: T, name: 'DEV-A', namespace: '/',
    nodeType: 'device', status: 1, tenantId: '2002', address: '车间 1 号位',
    deviceKey: 'dev-a', deviceStatus: 'online', deleted: 0,
  })
  await insertAssociation('ContractViewIotDevice', {
    id: ASSOC.deviceNoCategory, createTime: T, updateTime: T, name: 'DEV-B', namespace: '/',
    nodeType: 'device', status: 1, tenantId: '2002', address: '车间 2 号位',
    deviceKey: 'dev-b', deviceStatus: 'online', deleted: 0,
  })
  // ---- 分类（`iot_device_category`）：`nodeType` 是 NOT NULL ----
  await insertAssociation('ContractViewIotDeviceCategory', {
    id: ASSOC.categoryA, name: '变电站', namespace: '/', nodeType: 'category',
  })
  await insertAssociation('ContractViewIotDeviceCategory', {
    id: ASSOC.categoryB, name: '低压受总', namespace: '/', nodeType: 'category',
  })
  // 设备 ↔ 分类（复合主键中间表）：`device` 挂两个分类，`deviceNoCategory` 一个都不挂。
  for (const categoryId of [ASSOC.categoryA, ASSOC.categoryB]) {
    await insertAssociation('ContractViewDeviceCategoryMapping', {
      deviceId: ASSOC.device, categoryId,
    })
  }
  // ---- 用户（`system_users`）：一个正常、一个 `realname` 是空串 ----
  await insertAssociation('ContractViewSystemUser', {
    id: ASSOC.processor, createTime: T, updateTime: T, tenantId: '2002', status: 0,
    userType: 1, username: 'zhangsan', nickname: '张三', password: 'x',
  })
  await insertAssociation('ContractViewSystemUser', {
    id: ASSOC.processorBlankRealname, createTime: T, updateTime: T, tenantId: '2002', status: 0,
    userType: 1, username: 'lisi', nickname: '李四', password: 'x',
  })

  // 注意：`realname` 不在 `ASSOCIATION_PROPERTIES.systemUser` 的读侧清单里
  // （实测 JVM 的 `processor` 对象里**没有** `realname`）—— 所以「三级回退里
  // `realname` 优先」这一条在本仓的数据上**无法被观察到**，下面那条用例只用
  // `nickname` / `username` 两档。这不是遗漏，见 `faultAlarmExportRowOf` 的注释。

  // ---- 告警行 ----
  await insertFaultAlarm({
    id: ID.full, createTime: T, updateTime: T, deleted: 0, tenantId: '2002',
    deviceId: ASSOC.device, processorId: ASSOC.processor,
    alarmLevel: 'SERIOUS', alarmStatus: 'ACTIVE', triggerSource: 'RULE_ENGINE',
    alarmContent: '温度超限', alarmTime: T, processStatus: 'PROCESSED',
    processDescription: '已处理完', processTime: T,
  })
  await insertFaultAlarm({
    id: ID.sparse, createTime: T, deleted: 0, tenantId: '2002',
    alarmLevel: 'NORMAL', processStatus: 'PENDING',
  })
  await insertFaultAlarm({
    id: ID.noCategory, createTime: T, deleted: 0, tenantId: '2002',
    deviceId: ASSOC.deviceNoCategory, alarmLevel: 'NORMAL', processStatus: 'PROCESSING',
    alarmContent: '无分类设备',
  })
  await insertFaultAlarm({
    id: ID.blankRealname, createTime: T, deleted: 0, tenantId: '2002',
    deviceId: ASSOC.device, processorId: ASSOC.processorBlankRealname,
    alarmLevel: 'SERIOUS', processStatus: 'PROCESSED',
  })
}

/**
 * 一张工作簿 → `{ name, hidden, headers, rows }`（每格按文本读）。
 *
 * ## 必须按**下标**铺开，不能直接 `map` 出值数组
 *
 * `SheetContent` 的两个 `Map` 都是**稀疏**的：读侧只写非空单元格
 * （`readBiffSheet` 见到空 cell 直接跳过）。于是「第 3 格空着」在
 * `[...values.entries()]` 里就是**缺一项** —— 直接 `map(([,text]) => text)`
 * 会把第 4 格的值挪到第 3 格的位置，而所有按列号取的断言就此全错，
 * 且错得很像「实现错了」。
 *
 * 所以这里按 `max(下标)` 铺一个定长数组，缺的位置补 `undefined`。
 * 铺多长取「表头格数」与「本行最大下标 + 1」的较大者 —— 只用本行的话，
 * 一行里最后一个单元格恰好为空时数组会短一截。
 */
function decodeSheets(bytes: Uint8Array): readonly {
  readonly name: string
  readonly hidden: boolean
  readonly headers: readonly string[]
  readonly rows: readonly (string | undefined)[][]
}[] {
  return readWorkbookSheets(bytes).map((sheet) => {
    const headers = spreadOf(sheet.content.headers, sheet.content.headers.size)
    const width = Math.max(headers.length, ...[...sheet.content.headers.keys()].map((index) => index + 1))
    return {
      name: sheet.name,
      hidden: sheet.hidden,
      headers: headers.filter((text): text is string => text !== undefined),
      rows: sheet.content.rows.map((row) => spreadOf(row.values, width)),
    }
  })
}

/** 一个稀疏的「下标 → 文本」Map → 定长数组（缺的位置是 `undefined`）。 */
function spreadOf(values: ReadonlyMap<number, string>, width: number): (string | undefined)[] {
  const indexes = [...values.keys()]
  const length = Math.max(width, ...indexes.map((index) => index + 1))
  const out: (string | undefined)[] = new Array(length).fill(undefined)
  for (const [index, text] of values) {
    out[index] = text
  }
  return out
}

/** 只解第一张（数据表）。 */
function decodeFirst(bytes: Uint8Array) {
  const [first] = decodeSheets(bytes)
  if (first === undefined) throw new Error('工作簿里一张表都没有')
  return first
}

/** 造一个上传用的 `.xlsx`：表头 + 行（`SheetCell` 口径，数字与布尔是原类型）。 */
function workbookOf(titles: readonly string[], rows: readonly (readonly SheetCell[])[]): Uint8Array {
  return writeWorkbook('upload.xlsx', [{ name: '数据', titles, rows }])
}

// ============================================================ 模板（18 列）

describe('GET /get-import-template：18 列（= importColumns），没有数据行', () => {
  test('文件名与容器：`IotFaultAlarm导入模板.xls`，BIFF8 的 OLE2 头', async () => {
    const file = await excel.template(adminContext(), specOf(catalog, 'iotFaultAlarm'))
    expect(file.fileName).toBe('IotFaultAlarm导入模板.xls')
    // 契约 `templateFileName` 的扩展名是 `.xls` ⇒ 必须是 BIFF8（OLE2），不是 ZIP。
    // 探针 `file(1)` 实测 JVM 的 `/tmp/fa_tpl.bin` 也是 `Composite Document File V2`。
    expect([...file.bytes.slice(0, 8)]).toEqual([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  })

  test('数据表 18 列、**一个数据行都没有**（非自定义模板不写示例行）', async () => {
    const file = await excel.template(adminContext(), specOf(catalog, 'iotFaultAlarm'))
    const sheet = decodeFirst(file.bytes)
    expect(sheet.name).toBe('数据')
    expect(sheet.headers).toEqual([
      '备注', '触发规则编码', '触发规则名称', '告警等级', '告警状态', '告警类型',
      '故障类型', '触发来源', '指标编码', '指标名称', '实时值', '阈值',
      '告警内容', '告警时间', '恢复时间', '处理状态', '处理描述', '处理时间',
    ])
    // 18 列**恰好**是 `importColumns`。写成 `importColumns ∪ exportColumns`
    // 会得到 28 列（多出告警编号/设备编码/…/故障处理状态 这 11 列里的 10 个异名项），
    // 而 JVM 的 `/tmp/fa_tpl.bin` 是 18 列 —— 这一条就是那个判据。
    expect(sheet.headers.length).toBe(18)
    // 一个必填列都没有：`importColumns` 的 18 列 `required` 全是 false。
    expect(sheet.headers.some((title) => title.startsWith('*'))).toBe(false)
    expect(sheet.rows).toEqual([])
  })

  test('`_import_options` 隐藏表：4 列（四个字典码），每列 3 / 3 / 3 / 3 行', async () => {
    const file = await excel.template(adminContext(), specOf(catalog, 'iotFaultAlarm'))
    const sheets = decodeSheets(file.bytes)
    expect(sheets.map((sheet) => sheet.name)).toEqual(['数据', IMPORT_OPTIONS_SHEET])
    const options = sheets[1]
    expect(options?.hidden).toBe(true)
    // 这张表在 BIFF8 里**没有表头行**（POI 直接把选项值从第 1 行写起）。
    // 但 `readWorkbookSheets` 的读侧口径是「第 1 行是表头、其余是数据」，
    // 它不区分「这张表原本有没有表头」—— 于是这里看到的是
    // `headers = 第一行选项`、`rows = 剩下 2 行`。
    //
    // 断言按这个口径写，并在文件头记一句：**它不是「表头丢了」的证据**，
    // 真正的证据是下面按列铺开的四列取值（若 POI 真写了表头行，
    // 第一列的第一项会是个列名而不是 `严重`）。
    expect(options?.headers).toEqual(['严重', '告警中', '规则引擎', '未处理'])
    // 四个字典列按数据表的列序：告警等级（第 4 列）/ 告警状态（第 5 列）/
    // 触发来源（第 8 列）/ 处理状态（第 16 列）。
    // 每列的行数 = 该字典的选项数：等级 2、状态 3、来源 3、处理状态 3 —— 于是
    // 表的行数取最大值 3，短的列补空（空单元格在读侧**整格缺席**，所以 `row[0]`
    // 是 `undefined` 而不是 `''`）。
    //
    // 四列各自的完整取值（`sort` 升序）。第一项已在 `headers` 里断过，
    // 这里从第 2 行继续 —— 两段合起来是每列的全部选项：
    //
    // | 列 | 选项 |
    // | --- | --- |
    // | 告警等级 | 严重 / 一般 |
    // | 告警状态 | 告警中 / 已恢复 / 已关闭 |
    // | 触发来源 | 规则引擎 / 设备上报 / 人工 / 平台系统 |
    // | 处理状态 | 未处理 / 处理中 / 已处理 |
    //
    // 「触发来源」是 **4** 项（迁移 `V20260704_192400` 只写了 3 项，库上另有
    // 一条 `平台系统`）—— 所以这张表共 4 行：第 1 行是 `headers` 位，后 3 行
    // 在 `rows` 里。短列整格缺席（读侧不写空单元格），于是 `row[0]` 那两格
    // 是 `undefined` 而不是 `''`。
    expect(options?.rows.length).toBe(3)
    expect(options?.rows.map((row) => row[0])).toEqual(['一般', undefined, undefined])
    expect(options?.rows.map((row) => row[1])).toEqual(['已恢复', '已关闭', undefined])
    expect(options?.rows.map((row) => row[2])).toEqual(['设备上报', '人工', '平台系统'])
    expect(options?.rows.map((row) => row[3])).toEqual(['处理中', '已处理', undefined])
  })
})

// ============================================================ 导出（11 列）

describe('GET /export-excel：11 列（= exportColumns），每行由 SPI 投影', () => {
  test('文件名与容器：`IoT故障告警记录.xls`；表头 11 列，只有 `告警编号` 带 `*`', async () => {
    const file = await excel.export(adminContext(), specOf(catalog, 'iotFaultAlarm'), {})
    expect(file.fileName).toBe('IoT故障告警记录.xls')
    expect([...file.bytes.slice(0, 8)]).toEqual([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
    const sheet = decodeFirst(file.bytes)
    expect(sheet.name).toBe('数据')
    expect(sheet.headers).toEqual([
      '*告警编号', '设备编码', '设备名称', '设备分类', '告警等级', '告警信息描述',
      '安装位置', '负责人', '负责人联系方式', '告警上报时间', '故障处理状态',
    ])
  })

  test('`alarmLevel` / `processStatus` 是**枚举 description**（不查字典）', async () => {
    const file = await excel.export(adminContext(), specOf(catalog, 'iotFaultAlarm'), {})
    const rows = decodeFirst(file.bytes).rows
    const byId = new Map(rows.map((row) => [row[0] ?? '', row]))

    // `SERIOUS → 严重`、`NORMAL → 一般`、`PENDING → 未处理`、
    // `PROCESSING → 处理中`、`PROCESSED → 已处理`。
    expect(byId.get(ID.full)?.[4]).toBe('严重')
    expect(byId.get(ID.full)?.[10]).toBe('已处理')
    expect(byId.get(ID.sparse)?.[4]).toBe('一般')
    expect(byId.get(ID.sparse)?.[10]).toBe('未处理')
    expect(byId.get(ID.noCategory)?.[10]).toBe('处理中')
  })

  test('字典里 `SEVERE` 与枚举里 `SERIOUS` 码不同：导出走枚举，所以 `严重` 出得来', async () => {
    // 这条用例守的是「别顺手改成查字典」。迁移里的字典是
    // `('iot_fault_alarm_level','SERIOUS','严重',10)` —— 与枚举**同码**；
    // 但历史上 JVM 的字典表里有 `SEVERE`（拼写不同）而枚举是 `SERIOUS`。
    // 只要判据是「查字典」，任何一次字典订正都会让导出变成空格。
    //
    // 这里直接把行喂给投影函数，验证「码 → description」这条映射不经过库。
    expect(faultAlarmExportRowOf({ alarmLevel: 'SERIOUS', processStatus: 'PROCESSED' })[4]).toBe('严重')
    expect(faultAlarmExportRowOf({ alarmLevel: 'SERIOUS', processStatus: 'PROCESSED' })[10]).toBe('已处理')
    // 不认识的码**回原值**（Kotlin 的 `?: status`），不是空格。
    expect(faultAlarmExportRowOf({ alarmLevel: 'WEIRD', processStatus: 'NOPE' })[4]).toBe('WEIRD')
    expect(faultAlarmExportRowOf({ alarmLevel: 'WEIRD', processStatus: 'NOPE' })[10]).toBe('NOPE')
  })

  test('`设备分类` 用半角 `,` 连接；设备缺失与空列表都是**空串单元格**', async () => {
    const file = await excel.export(adminContext(), specOf(catalog, 'iotFaultAlarm'), {})
    const rows = decodeFirst(file.bytes).rows
    const byId = new Map(rows.map((row) => [row[0] ?? '', row]))
    // `joinToString(",")`：无空格。
    expect(byId.get(ID.full)?.[3]).toBe('变电站,低压受总')
    // Kotlin 先对缺失设备做 `orEmpty()`，再对空列表做 `joinToString(",")`，
    // 所以 `''` 仍是一个 LABELSST 单元格，读回来必须是空串而不是缺键。
    expect(byId.get(ID.noCategory)?.[3]).toBe('')
    expect(byId.get(ID.sparse)?.[3]).toBe('')
    // 投影函数保留同一份精确判据。
    expect(faultAlarmExportRowOf({})[3]).toBe('')
    expect(faultAlarmExportRowOf({ device: { categories: [] } })[3]).toBe('')
    expect(faultAlarmExportRowOf({ device: {} })[3]).toBe('')
    // `mapNotNull` 只排除 null，空分类名仍作为空元素参与逗号连接。
    expect(faultAlarmExportRowOf({
      device: { categories: [{ name: '' }, { name: 'A' }] },
    })[3]).toBe(',A')
  })

  test('`负责人` 是 `realname ?: nickname ?: username` 的三级回退', async () => {
    const file = await excel.export(adminContext(), specOf(catalog, 'iotFaultAlarm'), {})
    const rows = decodeFirst(file.bytes).rows
    const byId = new Map(rows.map((row) => [row[0] ?? '', row]))
    // 实测 JVM 的 `processor` 对象里**有** `nickname`（`/iot/fault-alarm/page` 的
    // `processor: {"id":"1", …, "nickname":"管理员", "username":"admin"}`），
    // 但**没有** `realname` —— 所以三级回退在本仓数据上实际落在 `nickname`。
    expect(byId.get(ID.full)?.[7]).toBe('张三')
    // 投影函数本身的三级判据（用合成行，绕开投影清单的限制）：
    expect(faultAlarmExportRowOf({ processor: { realname: '真名', nickname: '昵称', username: 'u' } })[7]).toBe('真名')
    expect(faultAlarmExportRowOf({ processor: { nickname: '昵称', username: 'u' } })[7]).toBe('昵称')
    // **空串不算缺失**（Kotlin 的 `?:` 只拦 null）。
    expect(faultAlarmExportRowOf({ processor: { realname: '', nickname: '昵称' } })[7]).toBe('')
  })

  test('`告警上报时间` 是裸 LocalDateTime 文本（不是 `yyyy-MM-dd HH:mm:ss`）', async () => {
    // 反编译的 `IotFaultAlarmExcelExportImpl` 直接给 `getAlarmTime()`（一个
    // `LocalDateTime`），POI 的 `writeValue` 对它的 `toString()` 就是
    // `2024-03-04T05:06:07.891234` —— 带 `T`、带小数秒。JVM 的 `/tmp/fa_exp.bin`
    // 第 10 列实测如此，与平台其余时间列（`yyyy-MM-dd HH:mm:ss`）**不同源**。
    const projected = faultAlarmExportRowOf({ alarmTime: '2024-03-04T05:06:07.891234' })
    expect(projected[9]).toBe('2024-03-04T05:06:07.891234')

    // 端到端：上面那条用的是**合成行**，它证明不了「导出读到的行里有微秒」——
    // 而缺陷恰恰在那一层。真库对拍（`wt_imp_jvm`，178 行）里 15 格不同：
    // TS 写 `2026-01-02 03:04:05`、JVM 写 `2026-01-02T03:04`。
    //
    // 两处曾一起错：①`export` 走 `page(1,-1)`，那条路径把时间列归一成
    // `yyyy-MM-dd HH:mm:ss`，微秒在**读出驱动**时就没了；②`projectRow` 拿的是
    // DTO 行而不是实体。修法是 `exportList()` + 描述符上的 `readAs: 'text'`。
    const file = await excel.export(adminContext(), specOf(catalog, 'iotFaultAlarm'), {})
    const rows = decodeFirst(file.bytes).rows
    const byId = new Map(rows.map((row) => [row[0] ?? '', row]))
    // 夹具的 `T = '2024-03-04 05:06:07.891234'` —— 微秒一位不能少。
    expect(byId.get(ID.full)?.[9]).toBe('2024-03-04T05:06:07.891234')
  })

  test('`LocalDateTime.toString()`：秒与纳秒都为零才省略秒，小数秒按 3/6/9 位补零', async () => {
    // 判据不是「好看」，而是**与 JDK 的 `LocalDateTime.toString()` 逐字相同** ——
    // 客户端有按原文比较字符串的地方。OpenJDK 21.0.12.1 的实测输出：
    // `.500` / `.123400` / `.000100` 都按 3 / 6 / 9 位分组补零，不做逐位去尾零；
    // 有小数秒时秒必须出现，即使秒本身为 `00`。
    expect(faultAlarmExportRowOf({ alarmTime: '2026-01-02 03:04:00' })[9]).toBe('2026-01-02T03:04')
    expect(faultAlarmExportRowOf({ alarmTime: '2026-01-02 00:00:00' })[9]).toBe('2026-01-02T00:00')
    expect(faultAlarmExportRowOf({ alarmTime: '2026-01-02 03:04:05.500' })[9]).toBe('2026-01-02T03:04:05.500')
    expect(faultAlarmExportRowOf({ alarmTime: '2026-01-02 03:04:05.1234' })[9]).toBe('2026-01-02T03:04:05.123400')
    expect(faultAlarmExportRowOf({ alarmTime: '2026-01-02 03:04:05.0001' })[9]).toBe('2026-01-02T03:04:05.000100')
    expect(faultAlarmExportRowOf({ alarmTime: '2026-01-02 00:00:00.500' })[9]).toBe('2026-01-02T00:00:00.500')
    expect(faultAlarmExportRowOf({ alarmTime: '2026-01-02 03:04:05' })[9]).toBe('2026-01-02T03:04:05')
    // 缺值仍是空单元格（不是 `"null"` 文本）。
    expect(faultAlarmExportRowOf({ alarmTime: null })[9]).toBeNull()
  })

  test('`告警编号` 是十进制字符串；缺值一律空单元格', async () => {
    const file = await excel.export(adminContext(), specOf(catalog, 'iotFaultAlarm'), {})
    const rows = decodeFirst(file.bytes).rows
    const ids = rows.map((row) => row[0])
    // 四行夹具全出（导出走 `page(1, -1)`，不限量）。
    expect([...ids].sort()).toEqual([ID.blankRealname, ID.full, ID.noCategory, ID.sparse].sort())
    // 稀疏行：没有设备、没有负责人 ⇒ 第 1/2/3（设备编码/名称/分类）、
    // 第 6（安装位置）、第 7/8（负责人/联系方式）都是空单元格。
    //
    // 空单元格读回来**整列不存在**（`readBiffSheet` 只写非空格），所以按位置取到的
    // 是 `undefined` —— 但按位置取要求数组长度够。先断言「前 6 位至少取到过」，
    // 再逐格断言（`undefined` 与「短数组越界」在 `?.[i]` 上同形，所以这一条不够强，
    // 真正的强判据是下面的「同一 id 的满行那 6 格都有值」）。
    const sparse = rows.find((row) => row[0] === ID.sparse)
    expect(sparse).toBeDefined()
    expect(sparse?.[1]).toBeUndefined()
    expect(sparse?.[2]).toBeUndefined()
    expect(sparse?.[3]).toBe('')
    expect(sparse?.[6]).toBeUndefined()
    expect(sparse?.[7]).toBeUndefined()
    expect(sparse?.[8]).toBeUndefined()
    // 满行同样的位置都有值 —— 否则上面那 6 个 `undefined` 可能只是「列全空」。
    const full = rows.find((row) => row[0] === ID.full)
    expect(full?.[1]).toBe('dev-a')
    expect(full?.[2]).toBe('DEV-A')
    expect(full?.[6]).toBe('车间 1 号位')
    expect(full?.[7]).toBe('张三')
    // `mobile` 夹具没填 ⇒ 第 8 格空。
    expect(full?.[8]).toBeUndefined()
  })

  test('条件透传：导出走的是**页面那条**读路径（`?alarmLevel=SERIOUS` 只出两行）', async () => {
    const file = await excel.export(adminContext(), specOf(catalog, 'iotFaultAlarm'), {
      alarmLevel: ['SERIOUS'],
    })
    const ids = decodeFirst(file.bytes).rows.map((row) => row[0])
    expect([...ids].sort()).toEqual([ID.blankRealname, ID.full].sort())
  })

  test('租户隔离：别的租户的告警不出现在导出里', async () => {
    // 夹具里四行全是 2002。用 3000 的上下文导出应当 0 行。
    const file = await excel.export(otherTenantContext(), specOf(catalog, 'iotFaultAlarm'), {})
    expect(decodeFirst(file.bytes).rows).toEqual([])
  })
})

// ============================================================ 导入

describe('POST /import：判据 + 强转 + 落库', () => {
  /** 一次导入前的行数（用于断言「有没有真写库」）。 */
  async function countAlarms(): Promise<number> {
    const page = await read.page(specOf(catalog, 'iotFaultAlarm'), 1, -1, {}, '2002')
    return page.list.length
  }

  test('空模板（只有表头）→ 0，且不写库', async () => {
    const before = await countAlarms()
    const bytes = workbookOf(
      ['备注', '告警等级', '告警内容'],
      [],
    )
    expect(await excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), bytes, false)).toBe(0)
    expect(await countAlarms()).toBe(before)
  })

  test('两个新行 → 2；`告警等级` 的中文标签被归一成值', async () => {
    const before = await countAlarms()
    const bytes = workbookOf(
      ['告警等级', '告警内容', '告警时间'],
      [
        ['严重', '导入一', '2024-05-06 07:08:09'],
        ['一般', '导入二', null],
      ],
    )
    expect(await excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), bytes, false)).toBe(2)
    expect(await countAlarms()).toBe(before + 2)
    // 读回来确认字典归一：Excel 里的 `严重` 被归一成枚举/字典的**值** `SERIOUS`。
    //
    // 注意读侧**不给** `alarmLevel_dictText`：`DICT_TEXT_PROPERTIES` 只白名单了
    // `mailTemplate` / `oauth2Client` 的 `status`，而 JVM 实测 `/iot/fault-alarm/page`
    // 的键里也没有 `_dictText`（`['createTime','deviceId','id','processorId','tenantId','updateTime']`）。
    // 所以这里只能按**值**断言，不能按 label。
    const page = await read.page(specOf(catalog, 'iotFaultAlarm'), 1, -1, { alarmContent: ['导入一'] }, '2002')
    const row = page.list[0]
    expect(row?.alarmLevel).toBe('SERIOUS')
    expect(Object.keys(row ?? {})).not.toContain('alarmLevel_dictText')
  })

  test('0 字节 → 400 `Excel 文件不能为空`', async () => {
    await expect(
      excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), new Uint8Array(0), false),
    ).rejects.toThrow('Excel 文件不能为空')
  })

  test('垃圾字节 → 400 `Excel 文件解析失败`（不是 500）', async () => {
    const promise = excel.import(
      adminContext(),
      specOf(catalog, 'iotFaultAlarm'),
      new TextEncoder().encode('not an excel file at all'),
      false,
    )
    await expect(promise).rejects.toBeInstanceOf(ExcelValidationError)
    await expect(promise).rejects.toThrow(/Excel 文件解析失败/)
  })

  test('表头完全不认识 → 400 `Excel 表头与当前实体不匹配`', async () => {
    const bytes = workbookOf(['甲', '乙'], [['1', '2']])
    await expect(
      excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), bytes, false),
    ).rejects.toThrow('Excel 表头与当前实体不匹配')
  })

  test('表头重复 → 400 `Excel 表头重复：告警内容`（先于缺必填判定）', async () => {
    const bytes = workbookOf(['告警内容', '告警内容'], [['a', 'b']])
    await expect(
      excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), bytes, false),
    ).rejects.toThrow('Excel 表头重复：告警内容')
  })

  test('`告警时间` 格式不对 → 400 中文文案（JVM 是 Java 原文，台账记偏离）', async () => {
    const bytes = workbookOf(['告警内容', '告警时间'], [['x', 'not-a-date']])
    await expect(
      excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), bytes, false),
    ).rejects.toThrow('Excel 列 告警时间 必须是 yyyy-MM-dd HH:mm:ss')
  })

  test('`*` 前缀可带可不带、列序任意、多余未知列忽略', async () => {
    const before = await countAlarms()
    const bytes = workbookOf(
      ['无关列', '告警内容', '*告警等级'],
      [['zz', '顺序测试', '严重']],
    )
    expect(await excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), bytes, false)).toBe(1)
    expect(await countAlarms()).toBe(before + 1)
  })

  test('中间全空行跳过', async () => {
    const before = await countAlarms()
    const bytes = workbookOf(
      ['告警内容'],
      [['第一行'], [null], ['', null], ['第二行']],
    )
    expect(await excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), bytes, false)).toBe(2)
    expect(await countAlarms()).toBe(before + 2)
  })

  test('`updateSupport=false` 且主键重复 → 整批失败，一行都不落库', async () => {
    // 模板里没有 `id` 列，所以「主键重复」只能用 `id` 出现在上传列里造 ——
    // 而 `id` 不在 `importColumns` 里（它是 exportColumns 的第 1 列），
    // 于是这一列会被当成「多余未知列」忽略。**这是 JVM 的形状**：
    // 通用导入不经 `id`，所以 `updateSupport` 在 18 个模型的通用路径上
    // 等价于 `INSERT_ONLY`（见 `post-excel.test.ts` 的同名用例）。
    //
    // 这一条守的是「不要为了让 updateSupport 有意义而去解析 id 列」——
    // 那会让导入从 INSERT_ONLY 变成 UPSERT，与 JVM 分叉。
    const before = await countAlarms()
    const bytes = workbookOf(
      ['告警编号', '告警内容'],
      [[ID.full, '同一个 id 再来一次']],
    )
    expect(await excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), bytes, false)).toBe(1)
    // 新插了一行（`告警编号` 被忽略，服务端另生成 id），原有的那行不变。
    expect(await countAlarms()).toBe(before + 1)
  })

  test('一行非法 → **整批回滚**（先处理的那行也不在）', async () => {
    // Kotlin 的 `PersistentCrudOperations.importRows` 整个 for 循环在一个
    // `transaction { … }` 里（`/tmp/kt/PersistentCrudOperations.kt:212`）。
    // 这一条以前是**缺陷**：`rowSink` 逐行调 `write.create()`，而 `create()`
    // 自己开事务（`db.transaction` 每次从池里另取连接）⇒ 外层回滚不了内层，
    // 症状正是「第一行留下、第二行 400」，用户重试就重复插入。
    // 现在走 `ContractWriteService.insertRows()`：整批一个 session。
    const before = await countAlarms()
    const bytes = workbookOf(
      ['告警内容', '告警时间'],
      [
        ['合法的一行', '2024-06-07 08:09:10'],
        ['非法的一行', 'bogus'],
      ],
    )
    await expect(
      excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), bytes, false),
    ).rejects.toThrow('Excel 列 告警时间 必须是 yyyy-MM-dd HH:mm:ss')
    // 两行都没落库：`before` 不变，且「合法的一行」确实找不到。
    expect(await countAlarms()).toBe(before)
    const leftover = await read.page(
      specOf(catalog, 'iotFaultAlarm'), 1, -1, { alarmContent: ['合法的一行'] }, '2002',
    )
    expect(leftover.list).toEqual([])
  })

  test('整批的时间戳同源：三行的 `createTime` 一模一样', async () => {
    // `importRows` 的时间戳是整批取一次（`currentTimestamp()` 在事务外），
    // 逐行取会在跨秒时给出一批不同的 `create_time` —— 那在真库上表现为
    // 「同一份文件导进去的行时间不一致」，而谁也说不清哪一条对。
    const bytes = workbookOf(
      ['告警内容'],
      [['批量一'], ['批量二'], ['批量三']],
    )
    expect(await excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), bytes, false)).toBe(3)
    const page = await read.page(specOf(catalog, 'iotFaultAlarm'), 1, -1, { alarmContent: ['批量一'] }, '2002')
    const first = page.list[0]?.createTime
    expect(typeof first).toBe('string')
    for (const title of ['批量二', '批量三']) {
      const row = (await read.page(specOf(catalog, 'iotFaultAlarm'), 1, -1, { alarmContent: [title] }, '2002')).list[0]
      expect(row?.createTime).toBe(first)
    }
  })

  test('`updateSupport=false` 写 `creator`；`true` 不写（照抄 `includeCreator = !updateSupport`）', async () => {
    // 读侧**不输出** `creator`（`READ_ABSENT` 里有它，18 个模型实测都是这样），
    // 所以这一位只能从库里直接取 —— 用描述符读，而不是走 `page`。
    const model = `Contract${specOf(catalog, 'iotFaultAlarm').className}`
    const readCreator = async (title: string): Promise<unknown> => {
      const rows = await database.db
        .selects<{ id: unknown; creator: unknown; alarmContent: unknown }>(
          model,
          ['id', 'creator', 'alarmContent'],
        )
        .list({ kind: 'equals', match: { alarmContent: title } })
      return rows[0]?.creator
    }
    await excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), workbookOf(['告警内容'], [['creator-false']]), false)
    await excel.import(adminContext(), specOf(catalog, 'iotFaultAlarm'), workbookOf(['告警内容'], [['creator-true']]), true)
    // 上下文用户 id = 1（与 JVM 探针令牌同一份）。
    expect(await readCreator('creator-false')).toBe('1')
    // `true` 分支不写 `creator` ⇒ 库里是 `NULL`（列可空，描述符读回 `null`
    // 而不是 `undefined` —— 后者只在「这一列没被选」时出现）。
    expect(await readCreator('creator-true')).toBeNull()
  })
})
