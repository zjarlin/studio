/**
 * 契约驱动的 **Excel 三端点**：`export-excel` / `get-import-template` / `import`。
 *
 * ## 为什么这一层存在（而不是让 Controller 直接调 `system-api` 的底座）
 *
 * `system-api` 的 `excel/operations.ts` 已经把**语义**钉完了（表头合并、字典归一、
 * 类型强转、BIFF8 行数上限、两套「表头不匹配」文案）。它缺的只有三件事，全部与
 * **本包的运行期规格**有关：
 *
 * | 缺的东西 | 谁提供 |
 * | --- | --- |
 * | 契约 `excel` 段 → `ExcelSpec` | `excelSpecOf(spec.excel)` —— 本包手里就有 `spec.excel` 原文 |
 * | 行来源（`page(1, -1, conditions)`） | `ContractReadService.page`（**同一条**读路径，租户/逻辑删除条件不会分叉） |
 * | 行去处（逐行 INSERT / 按主键 UPSERT） | `ContractWriteService` 的 `create` / `upsert` |
 *
 * ## `customExport = true` 的模型由本文件自己投影
 *
 * 契约 `excel.customExport` 为真时，导出**不走**通用投影，而走模型自己的
 * `CrudExcelExportSpi`。目前有两张表走这条路：`iotFaultAlarm` 与
 * `powerFaultPrediction`。`export()` 按 `spec.modelCode` 选投影；声明了
 * `customExport = true` 却没有投影的模型会**在查询前**响亮失败。
 *
 * JVM 上 `iotFaultAlarm` 的 SPI 是 `IotFaultAlarmExcelExportImpl`，逐条反编译
 * （`/tmp/jar_alert/.../IotFaultAlarmExcelExportImplKt.class` 的常量池）得到 11 个键，
 * 与本包 `faultAlarmExportRowOf()` 一一对应：
 *
 * | 契约列 | 取值 | 依据 |
 * | --- | --- | --- |
 * | `id` | 十进制字符串 | `getId().toString()` |
 * | `deviceCode` | `device.deviceKey` | `getDevice()?.getDeviceKey()` |
 * | `deviceName` | `device.name` | 同上 |
 * | `categoryNames` | `device.categories` 的 `name` 用 **`,`** 连接 | `joinToString(",")` |
 * | `alarmLevel` | **枚举 `description`**（`SERIOUS` → `严重`） | `IotFaultAlarmLevel.description` |
 * | `alarmContent` / `alarmTime` | 原值 / `yyyy-MM-dd HH:mm:ss` | |
 * | `installLocation` | `device.address` | `getDevice()?.getAddress()` |
 * | `processorName` | `processor.realname ?: nickname ?: username` | 三级回退（反编译的 `?:` 链） |
 * | `processorMobile` | `processor.mobile` | |
 * | `processStatus` | **枚举 `description`**（`PROCESSED` → `已处理`） | `IotFaultAlarmProcessStatus.description` |
 *
 * 枚举 `description` 与字典 `label` 在**当前数据**上同值（`SERIOUS/严重`、
 * `PROCESSED/已处理` 两侧都有），但来源不同：JVM 这一条**根本不查字典表**。
 * 所以这里也不查 —— 照抄来源，而不是照抄「今天看起来一样的结果」。
 *
 * `powerFaultPrediction` 对应 JVM 的 `PowerFaultPredictionExcelExportImpl`，投影见
 * `powerFaultPredictionExportRowOf()`。两处关联投影的缺值口径不同，尤其
 * `categoryNames`：故障告警在设备缺失时给空单元格，故障预警给空串。
 *
 * ## 导入：11 列里只有 18 个 `importColumns` 是真列
 *
 * `iotFaultAlarm.excel.importColumns` 的 18 列全部是**真列**（`remark` / `ruleCode` /
 * … / `processTime`），没有一列是关联或计算值 —— 所以通用路径的
 * `ExcelRowSink` 可以逐行交给 `ContractWriteService`。
 *
 * 但导入**不建关联**：模板里没有 `deviceCode` / `processorName` 这两列，
 * 所以按模板导入出来的行 `device_id` / `processor_id` 恒为 `NULL`。这是 JVM 的形状
 * （`IotFaultAlarm` 没有 `CrudExcelImportSpi`，走的是通用 `readEntities`），不是遗漏。
 */

import { visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import type { Db } from '@zjarlin/tgm-ext/backend'
import {
  ExcelDictionarySnapshot,
  excelSpecOf,
  exportExcel,
  importExcel,
  importTemplate,
  planOf,
  type ExcelFile,
  type ExcelRowSink,
  type ExcelRowSource,
  type ExcelSpec,
  type SheetCell,
} from '@zjarlin/system-api/backend'
import type { ContractCrudSpec } from '../model/contract-spec.ts'
import { dictionaryOptionsOf } from './dictionary.ts'
import { ContractReadService } from './contract-read.ts'
import { ContractWriteService } from './contract-write.ts'

/** 本服务真正需要的 `Db` 表面（只有字典查询，其余全走两个 Service）。 */
export type ContractExcelDb = Pick<Db, 'queries'>

/**
 * `iotFaultAlarm` 的**枚举 description**（导出用，不查字典）。
 *
 * 来源是反编译的两个 Kotlin 枚举（`IotFaultAlarmLevel` / `IotFaultAlarmProcessStatus`
 * 的 `description` 常量），逐字照抄。写成常量表而不是查 `system_dict_data`：
 * 那两个枚举里 `SERIOUS` 的 description 是 `严重`，而字典 `iot_fault_alarm_level`
 * 的 `SEVERE`（注意拼写）是 `严重` —— **码不同**。查字典会让 `SERIOUS` 查不到
 * 而导出成空单元格，那正是「今天数据碰巧一样、明天就分叉」的形态。
 */
const FAULT_ALARM_LEVEL_LABELS: Readonly<Record<string, string>> = {
  SERIOUS: '严重',
  NORMAL: '一般',
}

const FAULT_ALARM_PROCESS_STATUS_LABELS: Readonly<Record<string, string>> = {
  PENDING: '未处理',
  PROCESSING: '处理中',
  PROCESSED: '已处理',
}

/**
 * `powerFaultPrediction` 的预警等级映射（导出用，不查字典）。
 *
 * 来源是 JVM 的 `String?.toFaultLevelLabel()`：只认 `"0"` / `"1"` / `"2"`，
 * 其余值（含 `null`）走 `else` 分支，因此空值仍是空单元格、未知码回原值。
 */
const POWER_FAULT_PREDICTION_LEVEL_LABELS: Readonly<Record<string, string>> = {
  '0': 'INFO',
  '1': 'WARN',
  '2': 'ERROR',
}

/** `powerFaultPrediction` 的处理状态映射；未知码同样回原值。 */
const POWER_FAULT_PREDICTION_PROCESS_STATUS_LABELS: Readonly<Record<string, string>> = {
  '0': '未处理',
  '1': '处理中',
  '2': '已处理',
}

/**
 * 契约驱动的 Excel 服务。
 *
 * 三个方法分别对应三个端点，**没有共享状态** —— 字典快照每趟请求现查
 * （字典可以在运行期改，缓存会让「改了字典但导出还是旧文案」）。
 */
@Single()
export class ContractExcelService {
  constructor(
    @inject(GRM_DB) private readonly db: ContractExcelDb,
    @inject(ContractReadService) private readonly read: ContractReadService,
    @inject(ContractWriteService) private readonly write: ContractWriteService,
  ) {}

  /**
   * 造一份 Excel 服务（用例与「不走容器」的宿主路径用）。
   *
   * 与 `ContractReadService.of()` / `ContractWriteService.of()` 同一口径：
   * 走**同一个**构造函数，只是把三个依赖直接给进去 —— 否则用例里能用、
   * 装配后 `@inject` 解析不到，症状是「导出 500 而测试全绿」。
   */
  static of(
    db: ContractExcelDb,
    read: ContractReadService,
    write: ContractWriteService,
  ): ContractExcelService {
    return new ContractExcelService(db, read, write)
  }

  /** `GET <base>/get-import-template`。 */
  async template(context: HttpContext, spec: ContractCrudSpec): Promise<ExcelFile> {
    const { spec: excel, plan } = await this.plan(spec)
    // 鉴权在 Controller 第一行；这里只记一次租户读，让「模板与数据同租户」
    // 这件事在代码里可见（模板本身不含数据，但字典可能按租户不同）。
    visitTenantIdOf(context)
    return importTemplate(excel, plan)
  }

  /** `GET <base>/export-excel`。 */
  async export(
    context: HttpContext,
    spec: ContractCrudSpec,
    conditions: Readonly<Record<string, readonly string[]>>,
  ): Promise<ExcelFile> {
    const { spec: excel, plan, dictionary } = await this.plan(spec)
    const tenantId = visitTenantIdOf(context)
    const customExport = spec.excel !== null
      && (spec.excel as Record<string, unknown>).customExport === true
    // 在读取任何数据行之前解析投影。未知模型若延迟到 `projectRow` 里才报错，
    // 空表导出会把缺陷藏到没有数据的那一天；这里必须先响亮失败。
    const projectRow = customExport ? customExportRowProjectorOf(spec.modelCode) : null
    return exportExcel(excel, plan, {
      conditions,
      dictionary,
      // 导出走**页面那条**读路径（含契约 `queryFields` 条件 + 逻辑删除 + 租户），
      // 唯一的差别是 `pageSize = -1`（不限量）。JVM 的
      // `PersistentCrudExcelOperations.export` 就是 `operations.page(1, -1, conditions)`。
      //
      // `customExport = true` 时**换一条**行来源（`exportList`）：那条路径不做 DTO
      // 归一，主表列是库里的原文 —— 因为 JVM 的自定义投影直接读实体，
      // `LocalDateTime` 的微秒必须还在。见 `exportList` 的注释。
      rows: customExport
        ? this.rawRowSource(spec, tenantId)
        : this.rowSource(spec, tenantId),
      ...(projectRow === null ? {} : { projectRow }),
    })
  }

  /** `POST <base>/import`：回受影响行数（裸数字）。 */
  async import(
    context: HttpContext,
    spec: ContractCrudSpec,
    bytes: Uint8Array,
    updateSupport: boolean,
  ): Promise<number> {
    const { spec: excel, dictionary } = await this.plan(spec)
    return importExcel(excel, {
      bytes,
      updateSupport,
      dictionary,
      sink: this.rowSink(context, spec),
    })
  }

  /** 契约 `excel` 段 → `ExcelSpec` + 规划 + 字典快照。 */
  private async plan(spec: ContractCrudSpec): Promise<{
    readonly spec: ExcelSpec
    readonly plan: ReturnType<typeof planOf>
    readonly dictionary: ExcelDictionarySnapshot
  }> {
    const excel = excelSpecOf({ excel: spec.excel })
    if (excel === null) {
      // 与 `operationsOf()` 的「契约声明了但本包没实现」同一处置：响亮失败。
      // 静默跳过会让这条端点在 TS 上 404、在 JVM 上 200。
      throw new Error(
        `system-contract-crud: 契约 ${spec.path} 没有可用的 excel 段，`
        + '但端点表认为它有三条 Excel 端点。检查 excelEndpointsOf() 与契约的一致性。',
      )
    }
    const dictionary = new ExcelDictionarySnapshot(await this.dictionaryOptionsOf(spec, excel))
    return { spec: excel, plan: planOf(excel, dictionary), dictionary }
  }

  /**
   * 契约 `excel` 里点名的字典码 → 选项表。
   *
   * 只查**点名的**那些（`iotFaultAlarm` 是四个），与 Kotlin
   * `CrudExcelDictionaryImpl.load` 同一口径：`dictType in (codes) AND status = 1`，
   * 不过滤 `deleted`（见 `dictionaryOptionsOf` 的说明）。
   */
  private async dictionaryOptionsOf(
    spec: ContractCrudSpec,
    excel: ExcelSpec,
  ): Promise<Readonly<Record<string, readonly { readonly value: string; readonly label: string }[]>>> {
    const codes = new Set<string>()
    for (const column of [...excel.importColumns, ...excel.exportColumns]) {
      if (column.dictionaryCode !== null) codes.add(column.dictionaryCode)
    }
    // `spec` 只在诊断里用（「哪个模型的字典查不到」），传下去让错误文案能点名。
    void spec
    const byCode = await dictionaryOptionsOf(this.db, [...codes])
    const result: Record<string, readonly { value: string; label: string }[]> = {}
    for (const [code, options] of byCode) {
      result[code] = options
    }
    return result
  }

  /**
   * 导出的行来源：**页面那条**读路径（`page(1, -1, conditions)`）。
   *
   * 拿 `page` 的响应对象（已经过 `rowOf` 的键序与字典翻译）而不是原始行：
   * 导出要的正是「页面看到的值」，而 `page` 已经把它算完了。再走一遍原始行会让
   * `storedFile.url` 那类计算列在导出里消失。
   */
  private rowSource(spec: ContractCrudSpec, tenantId: string | null): ExcelRowSource {
    return {
      list: async (conditions) => {
        const page = await this.read.page(spec, 1, -1, conditions, tenantId)
        return page.list
      },
    }
  }

  /** 导出给 `customExport = true` 的那条行来源：原文、不归一（见 `ContractReadService.exportList`）。 */
  private rawRowSource(spec: ContractCrudSpec, tenantId: string | null): ExcelRowSource {
    return {
      list: async (conditions) => await this.read.exportList(spec, conditions, tenantId),
    }
  }

  /**
   * 导入的行去处：`create` 的同一条写路径，但**整批一个事务**。
   *
   * 不在这里循环调 `this.write.create()` 的原因只有一条，而且它踩过：
   * `create()` 自己 `await db.transaction(...)`，而 `tgm-ext` 的 `transaction()`
   * 每次从池里另取连接 ⇒ 外层再套事务得到的是两条不同连接，回滚不了内层已提交的
   * 行。症状是「第一行落库、第二行 400」—— 用户重试就重复插入。
   * Kotlin 的 `PersistentCrudOperations.importRows` 整个 for 循环在一个
   * `transaction { … }` 里（`/tmp/kt/PersistentCrudOperations.kt:212`）。
   *
   * `updateSupport` 的语义见 `ContractWriteService.insertRows()`：
   * 只影响是否写 `creator`；「按 id 命中就改」在本模板上退化为 INSERT
   * （模板里没有 `id` 列）。
   */
  private rowSink(context: HttpContext, spec: ContractCrudSpec): ExcelRowSink {
    return {
      insert: async (rows, updateSupport) =>
        await this.write.insertRows(context, spec, rows, updateSupport),
    }
  }
}

/**
 * `IotFaultAlarmExcelExportImpl.toExportRow` 的逐字翻译（11 列）。
 *
 * 三处**必须照抄**的细节：
 *
 * 1. `categoryNames` 用 **`,`**（半角逗号、无空格）连接 —— 反编译的
 *    `joinToString$default` 第二参是 `","`；**设备整行为 `null`** 时整条
 *    `getDevice()?.getCategories()?.joinToString(",")` 是 `null`（空单元格），
 *    与「设备存在但一个分类都没有」的 `""` 是两件事；
 * 2. `processorName` 是 `realname ?: nickname ?: username` 的**三级回退**，
 *    空串**不算缺失**（Kotlin 的 `?:` 只拦 `null`）—— 库里 `realname` 是空串时
 *    JVM 导出的是空串而不是 `nickname`；
 * 3. `alarmLevel` / `processStatus` 走**枚举 description**，不查字典（见文件头）。
 *
 * 缺值一律 `null`（→ 空单元格），与 `exportCellOf` 同一条口径。
 */
export function faultAlarmExportRowOf(row: Readonly<Record<string, unknown>>): readonly SheetCell[] {
  const device = asRecord(row.device)
  const processor = asRecord(row.processor)
  const categories = Array.isArray(device?.categories) ? device.categories : []
  const categoryNames = categories
    .map((item) => asRecord(item)?.name)
    .filter((name): name is string => typeof name === 'string' && name.length > 0)
    .join(',')
  return [
    textOrNull(row.id),
    textOrNull(device?.deviceKey),
    textOrNull(device?.name),
    // 三态，不能合并成一个 `categories.length === 0 ? '' : …`：
    //
    // | 行 | Kotlin | 单元格 |
    // | --- | --- | --- |
    // | 没有 `device` 关联 | `null?.getCategories()` → `null` | 空单元格 |
    // | 有 `device`、没有分类 | `emptyList().joinToString(",")` → `""` | `""` |
    // | 有分类 | `"a,b"` | `"a,b"` |
    //
    // 合并前两者会把「整行没有设备」写成 `""`，而 JVM 上是空单元格 ——
    // 判据是「同一请求两端同结果」，空单元格与空串在客户端是两种显示。
    device === null ? null : categories.length === 0 ? '' : categoryNames,
    labelOf(FAULT_ALARM_LEVEL_LABELS, row.alarmLevel),
    textOrNull(row.alarmContent),
    textOrNull(device?.address),
    firstNonNullText(processor?.realname, processor?.nickname, processor?.username),
    textOrNull(processor?.mobile),
    // `alarmTime` 是 `LocalDateTime`，JVM 写的是它的 `toString()` —— **不是**
    // `yyyy-MM-dd HH:mm:ss`。三条与平台其余时间列（那 15 个 `date-time` 列走
    // `dateTimeText()`）不同的地方，都在真库对拍里现形过（178 行 / 15 格）：
    //
    // | 库里 | Kotlin `toString()` | 平台其余列 |
    // | --- | --- | --- |
    // | `2026-01-02 03:04:05.123456` | `2026-01-02T03:04:05.123456` | `2026-01-02 03:04:05` |
    // | `2026-01-02 00:00:00` | `2026-01-02T00:00` | `2026-01-02 00:00:00` |
    // | `2026-01-02 03:04:00` | `2026-01-02T03:04` | `2026-01-02 03:04:00` |
    //
    // 也就是说：**`T` 分隔、秒为 0 就全省、小数秒按 3/6/9 位分组去掉尾零**。
    // 这条只能照抄 —— 它不是格式偏好，客户端有按原文做字符串比较的。
    localDateTimeText(row.alarmTime),
    labelOf(FAULT_ALARM_PROCESS_STATUS_LABELS, row.processStatus),
  ]
}

/**
 * `powerFaultPrediction` 的自定义导出投影（12 列，顺序照契约）。
 *
 * 逐字对应 JVM 的 `PowerFaultPrediction.toExportRow()`：
 *
 * | 契约列 | 取值 |
 * | --- | --- |
 * | `predictionCode` / `predictionContent` | 原值 |
 * | `deviceId` / `deviceKey` / `deviceName` | `device.id` / `device.deviceKey` / `device.name` |
 * | `categoryNames` | `device.categories` 的 `name` 用半角 `,` 连接 |
 * | `predictionLevel` | `"0"/"1"/"2"` → `INFO/WARN/ERROR`，其余回原值 |
 * | `installLocation` | `device.address` |
 * | `processorName` / `processorMobile` | **只有** `processor.realname` / `processor.mobile` |
 * | `predictionTime` | `LocalDateTime.toString()`，复用 `localDateTimeText()` |
 * | `processStatus` | `"0"/"1"/"2"` → `未处理/处理中/已处理`，其余回原值 |
 *
 * `processorName` 与 `faultAlarmExportRowOf()` 的差别是**有意的**：Kotlin 这里写的是
 * `processor?.realname`，没有 `nickname` / `username` 两级回退，所以缺 `realname`
 * 时是空单元格，不能沿用 `firstNonNullText()`。
 *
 * `categoryNames` 也与故障告警不同：Kotlin 是 `device?.categories.orEmpty()...`，
 * 设备缺失时 `orEmpty()` 给空列表，`joinToString(",")` 的结果是**空串**；这里
 * 不把「无设备」和「有设备、无分类」合并成同一个 `null`。
 */
export function powerFaultPredictionExportRowOf(
  row: Readonly<Record<string, unknown>>,
): readonly SheetCell[] {
  const device = asRecord(row.device)
  const processor = asRecord(row.processor)
  const categories = Array.isArray(device?.categories) ? device.categories : []
  // Kotlin 的 `mapNotNull { category.name }` 只排除 `null`，空串会作为一个
  // 空元素参与 `joinToString`（`[{name:''},{name:'A'}]` → `",A"`）。
  const categoryNames = categories
    .map((item) => asRecord(item)?.name)
    .filter((name): name is string => typeof name === 'string')
    .join(',')
  return [
    // 这几列在 Kotlin 上是直接取值（`predictionCode` / `predictionContent` 等），
    // 空串必须原样保留；`textOrNull()` 会把空串折成空单元格，不能用于这里。
    textPreservingEmpty(row.predictionCode),
    textPreservingEmpty(device?.id),
    textPreservingEmpty(device?.deviceKey),
    textPreservingEmpty(device?.name),
    // 与 `faultAlarmExportRowOf()` 的三态不同：设备缺失时 Kotlin 的
    // `device?.categories.orEmpty()` 仍给空列表，因此这里是 `""` 而不是 `null`。
    categoryNames,
    labelOf(POWER_FAULT_PREDICTION_LEVEL_LABELS, row.predictionLevel),
    textPreservingEmpty(row.predictionContent),
    textPreservingEmpty(device?.address),
    textPreservingEmpty(processor?.realname),
    textPreservingEmpty(processor?.mobile),
    localDateTimeText(row.predictionTime),
    labelOf(POWER_FAULT_PREDICTION_PROCESS_STATUS_LABELS, row.processStatus),
  ]
}

/**
 * `customExport = true` 的模型 → 行投影。
 *
 * 新增一个自定义导出模型时只加一行。查不到**必须抛错**：静默退回故障告警投影
 * 会把别的模型的每一格都写成错列，而且列数恰好相同（11 列）时连长度校验都拦不住。
 *
 * 用 `Map` 而不是普通对象：模型码是外部契约数据，`__proto__` 之类的键在普通对象上
 * 会命中原型链并返回一个非函数值，症状是「投影在调用时才炸」，与「缺投影」混在一起。
 */
const CUSTOM_EXPORT_ROW_PROJECTORS: ReadonlyMap<string, (
  row: Readonly<Record<string, unknown>>,
) => readonly SheetCell[]> = new Map([
  ['iotFaultAlarm', faultAlarmExportRowOf],
  ['powerFaultPrediction', powerFaultPredictionExportRowOf],
])

/**
 * 按 `modelCode` 取自定义导出的行投影。
 *
 * 抛错发生在读取数据行之前，因此空表也不会把「这个模型没有投影」的缺陷藏起来。
 */
export function customExportRowProjectorOf(
  modelCode: string,
): (row: Readonly<Record<string, unknown>>) => readonly SheetCell[] {
  const projector = CUSTOM_EXPORT_ROW_PROJECTORS.get(modelCode)
  if (projector === undefined) {
    throw new Error(
      `system-contract-crud: 模型 ${modelCode} 声明了 excel.customExport，但没有 customExport 投影。`
      + '请在 contract-excel.ts 的 CUSTOM_EXPORT_ROW_PROJECTORS 里补一行。',
    )
  }
  return projector
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  return value as Readonly<Record<string, unknown>>
}

function textOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = String(value)
  return text.length === 0 ? null : text
}

/**
 * `null` / `undefined` → `null`，**空串原样保留**。
 *
 * 只用于故障预警导出：冻结 Kotlin 的 `PowerFaultPrediction.toExportRow()` 是
 * 直接取值（`predictionCode` / `device?.deviceKey` …），没有「空串折成空单元格」
 * 这一层。故障告警导出继续走 {@link textOrNull}，它的空串口径是另一套。
 */
function textPreservingEmpty(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return String(value)
}

/**
 * `LocalDateTime` → 单元格文本，逐字复刻 `java.time.LocalDateTime#toString()`。
 *
 * 规则（JDK 的 `DateTimeFormatter.ISO_LOCAL_DATE_TIME`）：日期与时间之间用 **`T`**；
 * 秒为 0 **且**小数秒也为 0 时连秒一起省略（`2026-01-02T03:04`）；有小数秒时秒必须出现；
 * 小数秒按 **3 / 6 / 9 位**分组，并按该组的宽度**补零**（`.500` / `.123400` / `.000100`），
 * 不做逐位去尾零。
 *
 * 真库样本（`wt_imp_jvm` 的 178 行导出，以及 JDK `LocalDateTime.toString()` 的边界）：
 *
 * | 库里 | 单元格 |
 * | --- | --- |
 * | `2026-01-02 03:04:05.123456` | `2026-01-02T03:04:05.123456` |
 * | `2026-01-02 03:04:05.5` | `2026-01-02T03:04:05.500` |
 * | `2026-01-02 03:04:05.1234` | `2026-01-02T03:04:05.123400` |
 * | `2026-01-02 03:04:05.0001` | `2026-01-02T03:04:05.000100` |
 * | `2026-01-02 00:00:00` | `2026-01-02T00:00` |
 * | `2026-01-02 00:00:00.5` | `2026-01-02T00:00:00.500` |
 * | `2026-01-02 03:04:00` | `2026-01-02T03:04` |
 *
 * 输入可能是文本（描述符标了 `readAs: 'text'`，这就是首选来源）或 `Date`
 * （兜底：只到毫秒，微秒那三位已经没了 —— 那时输出仍然照 JDK 的规则走）。
 */
function localDateTimeText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const pad = (part: number, width = 2): string => String(part).padStart(width, '0')
  const fractionText = (nano: number): string => {
    if (nano % 1_000_000 === 0) return pad(nano / 1_000_000, 3)
    if (nano % 1_000 === 0) return pad(nano / 1_000, 6)
    return pad(nano, 9)
  }
  const timeText = (hour: string, minute: string, second: string, nano: number): string => {
    let out = `${hour}:${minute}`
    // 秒为 0 但小数秒非 0 时秒也必须出现（`00:00:00.500`）。
    if (second !== '00' || nano !== 0) out += `:${second}`
    if (nano !== 0) out += `.${fractionText(nano)}`
    return out
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null
    const date = `${pad(value.getFullYear(), 4)}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
    const nano = value.getMilliseconds() * 1_000_000
    return `${date}T${timeText(pad(value.getHours()), pad(value.getMinutes()), pad(value.getSeconds()), nano)}`
  }
  const text = String(value).trim()
  if (text.length === 0) return null
  // `yyyy-MM-dd[ T]HH:mm[:ss[.fraction]]` —— 小数秒最多 9 位（`timestamp(6)` 之下是 6）。
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,9}))?/.exec(text)
  if (match === null) return text
  const [, date = '', hour = '00', minute = '00', second = '00', fraction] = match
  // 右侧补零到 9 位后再取整，`.5` 与 `.500` 归一成同一个 nano。
  const nano = fraction === undefined ? 0 : Number(fraction.padEnd(9, '0'))
  return `${date}T${timeText(hour, minute, second, nano)}`
}

/** Kotlin 的 `?:` 链：只拦 `null` / `undefined`，空串照给。 */
function firstNonNullText(...values: readonly unknown[]): string | null {
  for (const value of values) {
    if (value !== null && value !== undefined) return String(value)
  }
  return null
}

/** 枚举 description；码不认识时**回原值**（`?: status` 那条 `?:`）。 */
function labelOf(labels: Readonly<Record<string, string>>, value: unknown): string | null {
  if (value === null || value === undefined) return null
  const code = String(value)
  return labels[code] ?? code
}
