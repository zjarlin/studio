/**
 * **CRUD Excel 三部曲**：模板 / 导出 / 导入。
 *
 * 这一层是 Kotlin `PersistentCrudExcelOperations` + `CrudExcelCodec` +
 * `CrudExcelRowReader` + `CrudExcelSheetMapper` + `CrudExcelDictionarySnapshot`
 * 五个文件的合成翻译。它只认三样东西：
 *
 * ```
 * ExcelSpec（契约的 excel 段） │ SheetContent / SheetSpec（工作表形状） │ 一组回调（读库、写库、字典）
 * ```
 *
 * 于是它既不知道 ts-grm 也不知道 Elysia —— 上层的 Controller 把库访问包成
 * {@link ExcelRowSource} / {@link ExcelRowSink} / {@link ExcelDictionarySource}
 * 三个小接口传进来。这样「岗位用 Post 表、日志用 operate_log 表」不需要复制业务逻辑，
 * 而「某天换 ORM」也不需要重写这一层。
 *
 * ## 三处必须逐字照抄的判据
 *
 * 一、**模板列只来自 `importColumns`**（`CrudExcelCodec.writeTemplate` 的字节码为证：
 *    它只把 `spec.importColumns` 交给 `toImportSheetColumns`，参数里没有
 *    `exportColumns`）。**不是**「`importColumns ∪ exportColumns` 按标题合并」——
 *    那是本轮之前的一处猜测，会让 `iotFaultAlarm` 的模板变成 28 列（JVM 是 18 列）。
 *    合并只在**导出的 `required` / `options`** 上用得到
 *    （`toExportSheetColumns(exportColumns, importSheetColumns)` 的第二个参数）。
 *    标题比较用 `normalizedExcelTitle()`（去 `*` 前缀 + trim），因为 import 的
 *    `*编码` 与 export 的 `编码` 指的是同一列。
 *
 * 二、**表头校验的先后顺序**（`readValidatedRows`）：
 *
 *    ```
 *    重复表头 → 一个已知表头都没有 → 缺必填表头 → 逐行（空行跳过 → 必填单元格）
 *    ```
 *
 *    四条的顺序不可换。实测 JVM：表头是 `甲/乙` 时报「不匹配」而不是「缺少必填表头」；
 *    表头是 `名称`（只有一个合法列且不是必填列）时报「缺少必填表头」而不是「不匹配」；
 *    表头重复时先报重复。三条交错着改就会得到另一句话。
 *
 * 三、**字典归一的四种情形**（`CrudExcelDictionarySnapshot.normalize`）：
 *
 *    | 输入 | 结果 |
 *    | --- | --- |
 *    | 命中某个 `value` | 原样返回（**不再看 label**） |
 *    | 未命中 value，label 唯一命中 | 返回那个 `value` |
 *    | 未命中 value，label 命中多个 | 400 `Excel 列 X 的字典标签 'Y' 对应多个值` |
 *    | 都没命中 | 原样返回（让后续类型强转去报错） |
 *
 *    第四行是最反直觉的：`状态=99` 在 JVM 上是 **200 + 落库**（`status` 是 int 列，
 *    99 能塞进去）。把「字典里没有」当成 400 会让这条行为分叉。
 *
 * ## 与 JVM 的三处**有意偏离**（台账已记）
 *
 * 1. `updateSupport=true` 在 JVM 上 500（`SaveException$NeitherIdNorKey`，Jimmer 缺
 *    `@Key`）。这里按 **Kotlin 的意图**实现 UPSERT，而不是复刻 500 —— 复刻一个
 *    已确认的缺陷会把它永久固化。
 * 2. 表头样式（深蓝底白字、必填红字、批注、下拉、冻结、筛选、1000 行空样式）
 *    不复刻，见 `sheet.ts` 的 `SheetSpec` 注释。
 * 3. JVM 的数值强转错误文案是**Java 原文**（`For input string: "abc"`）。这里给
 *    中文（`Excel 列 顺序 必须是整数`）—— 与平台其余 400 文案同一语言。
 */
import { dateTimeTextOfDate } from '@zjarlin/date-kit/shared'
import {
  columnWidthsOf,
  type SheetCell,
  type SheetContent,
  type SheetSpec,
} from './sheet.ts'
import { toExcelFileName, type ExcelColumnSpec, type ExcelSpec } from './spec.ts'
import { ExcelRowLimitError } from './biff.ts'
import { EXCEL_EMPTY_MESSAGE, readWorkbookSheet, writeWorkbook } from './workbook.ts'

/** 必填表头的前缀（`RequiredCrudExcelColumn *= "*"`）。 */
const REQUIRED_HEADER_PREFIX = '*'

/** 一份 Excel 文件（名字 + 字节）。 */
export interface ExcelFile {
  readonly fileName: string
  readonly bytes: Uint8Array
}

/**
 * 导出时的行来源：`page(1, -1, conditions)` 的那一半。
 *
 * 收 `conditions` 而不是已经过滤好的行：Kotlin 的 `export` 是
 * `operations.page(1, -1, conditions)` —— 即「导出走**同一条**查询路径」。
 * 在 Controller 里先查好再传进来，会让「导出用的条件」与「`/page` 用的条件」
 * 有机会分叉（最典型：导出忘了 `tenantCondition()`）。
 */
export interface ExcelRowSource {
  /** 全量行（`page(1, -1, …)` 的语义）；每行是「属性名 → 值」。 */
  list(conditions: Readonly<Record<string, readonly string[]>>): Promise<readonly Readonly<Record<string, unknown>>[]>
}

/** 导入时的行去处。`updateSupport` 决定 INSERT_ONLY 还是 UPSERT。 */
export interface ExcelRowSink {
  /**
   * 写入若干行（属性名 → 已强转的值）。
   *
   * 返回**受影响行数之和**（JVM 是 `affectedRowCount += saveResult.totalAffectedRowCount`，
   * 逐行累加）。整批在一个事务里：Kotlin 的 `importRows` 就是 `transaction { … }`。
   *
   * ## 第三个参数：Excel 行号（与 `rows` **同序**）
   *
   * `customImport = true` 的模型（用户）报错文案里带行号
   * （`Excel第2行：入职日期 格式错误`），而判据在**功能包**里 —— 平台层
   * 只做「按标题取值 + 原样透传」（见 {@link templateColumnToPlan}）。
   * 于是行号必须跟着行进 sink，否则功能包只能自己再读一遍文件。
   *
   * 通用路径（`customImport = false`）也照样给：Kotlin 那边的
   * `CrudExcelRawRow(rowNumber, values)` 两条路都有，只是通用路径的按行判据
   * （必填单元格 / 类型强转）已经在平台层做完，用不上它。
   *
   * 省掉它不影响任何现有实现（`role-excel.ts` / `post-excel.ts` 都不读）。
   */
  insert(
    rows: readonly Readonly<Record<string, unknown>>[],
    updateSupport: boolean,
    rowNumbers?: readonly number[],
  ): Promise<number>
}

/** 字典项（`value` / `label`）。 */
export interface DictionaryOption {
  readonly value: string
  readonly label: string
}

/** 字典来源：按字典码批量取（一次请求只查一次）。 */
export interface ExcelDictionarySource {
  /** 返回「字典码 → 选项表」，顺序按 `dictType asc, sort asc, id asc`（Kotlin 的 orderBy）。 */
  options(codes: ReadonlySet<string>): Promise<Readonly<Record<string, readonly DictionaryOption[]>>>
}

/** 三个端点的入参之一：字典来源。可省（没有字典列的模型不需要）。 */
export type ExcelDictionarySourceLike = ExcelDictionarySource

/**
 * 字典快照：一趟请求内**只读一次库**。
 *
 * 与 Kotlin `CrudExcelDictionarySnapshot` 同职责，含那四条归一判据（见文件头第三节）。
 * 过滤 `value` / `label` 为空白的项并**按 value 去重**（`distinctBy(value)`）：
 * 字典表里同一个 value 出现两次是运维能造出来的，而去重之前 `normalize` 的
 * 「唯一命中」判定会被那两条记录破坏。
 */
export class ExcelDictionarySnapshot {
  private readonly optionsByCode: ReadonlyMap<string, readonly DictionaryOption[]>

  constructor(optionsByCode: Readonly<Record<string, readonly DictionaryOption[]>>) {
    const normalized = new Map<string, readonly DictionaryOption[]>()
    for (const [code, options] of Object.entries(optionsByCode)) {
      const seen = new Set<string>()
      const kept: DictionaryOption[] = []
      for (const option of options) {
        if (option.value.trim().length === 0 || option.label.trim().length === 0) {
          continue
        }
        if (seen.has(option.value)) {
          continue
        }
        seen.add(option.value)
        kept.push(option)
      }
      normalized.set(code, kept)
    }
    this.optionsByCode = normalized
  }

  static empty(): ExcelDictionarySnapshot {
    return new ExcelDictionarySnapshot({})
  }

  /**
   * 某个字典的全部选项（`value` / `label` 对）。
   *
   * 功能包要自己按 `label → value` 归一（用户的 `dictionaryValue()` 与平台的
   * {@link normalize} 文案不同，且要带行号），所以把原始选项表也露出来 ——
   * 而不是让它在功能包里再查一次库（那会让「一趟请求只读一次字典」失效）。
   */
  optionsOf(code: string): readonly DictionaryOption[] {
    return this.optionsByCode.get(code) ?? []
  }

  /** 某个字典的全部 label（模板里的下拉选项）。 */
  labels(code: string): readonly string[] {
    const options = this.optionsByCode.get(code) ?? []
    return [...new Set(options.map((option) => option.label))]
  }

  /** 值 → 标签；没有这一项时回 `null`（导出时**保留原值**）。 */
  labelOf(code: string, value: string): string | null {
    return this.optionsByCode.get(code)?.find((option) => option.value === value)?.label ?? null
  }

  /** 见文件头第三节的四条判据。 */
  normalize(code: string, rawValue: string, columnTitle: string): string {
    const value = rawValue.trim()
    const options = this.optionsByCode.get(code) ?? []
    if (options.some((option) => option.value === value)) {
      return value
    }
    const matches = options.filter((option) => option.label === value)
    if (matches.length > 1) {
      throw new ExcelValidationError(`Excel 列 ${columnTitle} 的字典标签 '${value}' 对应多个值`)
    }
    const single = matches[0]
    return single === undefined ? value : single.value
  }
}

/**
 * 400 类的 Excel 错误：文案**原样**进响应信封的 `msg`。
 *
 * 用类而不是 `platformError('validation', …)`：本文件在 `system-api` 里，而
 * `platform-http` 的 `platformError` 会把文案包进一个带 `status` 的对象 ——
 * 那没问题，但导出层（`operations`）**不该**依赖 HTTP 语义（它也可能被命令行
 * 导出工具调用）。上层的路由把这里抛的错翻成 400 即可。
 */
export class ExcelValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ExcelValidationError'
  }
}

/** 一次导出/模板的规格（由 {@link planOf} 从契约算出）。 */
export interface ExcelPlan {
  /** 模板列（`importColumns ∪ exportColumns`，按标题合并）。 */
  readonly templateColumns: readonly PlanColumn[]
  /** 导出列（`exportColumns`，按标题与模板列对齐取 `required` / `options`）。 */
  readonly exportColumns: readonly PlanColumn[]
  /** 导入列（`importColumns`）；`customImport` 为真时是空数组。 */
  readonly importColumns: readonly PlanColumn[]
}

/** 规划好的一列：契约列 + 模板/导出的展示信息。 */
export interface PlanColumn {
  readonly column: ExcelColumnSpec
  readonly title: string
  readonly required: boolean
  readonly options: readonly string[]
  readonly description: string | null
}

/**
 * 一个**自定义**模板列（Kotlin `CrudExcelTemplateColumn`）。
 *
 * `customImport = true` 的模型（用户、IoT 设备）不走「`importColumns ∪ exportColumns`
 * 按标题合并」那条路：它们的模板列、标题、必填、示例值、下拉选项全部来自功能包里的
 * `CrudExcelImportSpi.template()`。这不是「更灵活的实现」，而是**契约里没有**这些
 * 信息 —— 用户的 `importColumns` 的 `description` 全是 `null`（标题会退化成属性名），
 * 而 JVM 的模板表头是 `账号` / `姓名` / `启用状态` 这些常量。
 */
export interface TemplateColumn {
  /** 不带 `*` 的标题；必填前缀由写侧拼。 */
  readonly title: string
  readonly required: boolean
  /** 示例值：模板第 2 行那一格。`null` 表示不填（整行示例值都为空时不写示例行）。 */
  readonly example: string | null
  /** 下拉选项（已按字典 / 目录算好）；空数组表示这一列没有下拉。 */
  readonly options: readonly string[]
}

/**
 * 下拉选项的隐藏工作表名（Kotlin `IMPORT_DROPDOWN_OPTION_SHEET`）。
 *
 * 它是 POI 那一侧 `DV` 的 `named range` 数据源：第 i 列 = 第 i 个「有 options 的列」。
 * 我们不写 `DV`（见 `sheet.ts` 的「不复刻」表），但这张表的**存在与内容**是契约级
 * 可断言的（实测 JVM 的模板与导出都带它），所以照写。
 */
export const IMPORT_OPTIONS_SHEET = '_import_options'

/**
 * 从契约 + 字典算出三份列表。
 *
 * ## 模板列**只**来自 `importColumns`（本轮修的一处偏差）
 *
 * 文件头第一节写的是「模板列 = `importColumns ∪ exportColumns` 按标题合并」——
 * 那是**猜的**，反编译 `CrudExcelCodec.writeTemplate` 后可以确认猜错了：
 *
 * ```java
 * // CrudExcelCodec.writeTemplate
 * CrudExcelSheetMapperKt.toImportSheetColumns(spec.getImportColumns(), dictionarySnapshot)
 * CollectionsKt.emptyList()          // ← rows：模板没有数据行
 * spec.getTemplateSheetName()
 * CrudExcelCodecKt.toExcelFileName(spec.getTemplateFileName())
 * ```
 *
 * 参数里**没有** `exportColumns`。全类里 `getExportColumns()` 只出现在两处：
 * 构造器的 `customExport ? emptyList() : spec.exportColumns`（给 `this.exportColumns`），
 * 与 `writeEntities` 里算导出的 `toExportSheetColumns`。`writeTemplate` 一次都没用。
 *
 * 症状对照（这就是本轮为什么要改）：`iotFaultAlarm` 的 `importColumns` 18 列、
 * `exportColumns` 11 列，合并后是 28 列，而 JVM 的模板是 **18 列**。
 * 对照组 `systemPost`：import 5 列（含 `remark`）/ export 4 列（不含），
 * JVM 模板 5 列 —— 恰好等于 importColumns；`system-logger` 的四张日志表
 * import 与 export 同为 11 列同序，模板 11 列 —— 三种情形都只有 importColumns 说得通。
 *
 * ## 合并只在**导出的 `required` / `options`** 上用得到
 *
 * `toExportSheetColumns(spec.exportColumns, importSheetColumns)` 的第二个参数才是
 * 「模板列」（Kotlin 那边它就是 `toImportSheetColumns(spec.importColumns, snapshot)`
 * 的结果），按 `normalizedExcelTitle` 匹配取 `required` / `example` / `options`。
 * 所以 `importByTitle` 的索引来源必须是 `importColumns`，不能是合并后的表。
 *
 * `customExport = true` 时 `exportColumns` 仍然**是表头来源**，只是每一行的取值
 * 走 SPI —— 这个结论没变（`PersistentCrudExcelOperations.export` 的字节码里
 * `exportSheetColumns` 用的就是 `spec.exportColumns`）。
 */
export function planOf(spec: ExcelSpec, dictionary: ExcelDictionarySnapshot): ExcelPlan {
  const planColumnOf = (column: ExcelColumnSpec): PlanColumn => ({
    column,
    title: column.title,
    required: column.required,
    options: column.dictionaryCode === null ? [] : dictionary.labels(column.dictionaryCode),
    description: column.description,
  })

  const importColumns: readonly PlanColumn[] = spec.importColumns.map(planColumnOf)
  // 模板列 = `toImportSheetColumns(spec.importColumns, snapshot)` —— 不含 exportColumns。
  const templateColumns: readonly PlanColumn[] = importColumns

  // `toExportSheetColumns(spec.exportColumns, importSheetColumns)`：导出的
  // `required` / `options` **取自**模板列（同标题），取不到才用自己的。
  // 这一点容易反：导出的表头不带 `*`（`exportColumns` 的 `required` 在契约里全是
  // false），但导入模板带。
  const importByTitle = new Map(templateColumns.map((column) => [normalizedTitle(column.title), column]))
  const exportColumns: readonly PlanColumn[] = spec.exportColumns.map((column) => {
    const matched = importByTitle.get(normalizedTitle(column.title))
    return {
      column,
      title: column.title,
      required: matched?.required ?? column.required,
      options: matched?.options ?? (column.dictionaryCode === null ? [] : dictionary.labels(column.dictionaryCode)),
      description: column.description ?? matched?.description ?? null,
    }
  })

  return { templateColumns, exportColumns, importColumns }
}

/**
 * 按 `normalizedTitle` 去重合并，保留首次出现的顺序。
 *
 * ⚠️ `planOf()` **不再用**它：模板列只取 `importColumns`（见文件头第一节）。
 * 保留这个函数是因为它是「按标题去重」这条判据的唯一实现，而 `system-logger`
 * 那四张日志表的 import/export 恰好同名同序 —— 将来若要复核「合并会不会多列」，
 * 需要一个能被单独调用的东西。
 */
export function mergeByTitle(columns: readonly PlanColumn[]): readonly PlanColumn[] {
  const seen = new Set<string>()
  const merged: PlanColumn[] = []
  for (const column of columns) {
    const key = normalizedTitle(column.title)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    merged.push(column)
  }
  return merged
}

/**
 * `normalizedExcelTitle()`：`trim().removePrefix("*").trim()`。
 *
 * 只去**一个**前缀：`**编码` 会变成 `*编码`（Kotlin 的 `removePrefix` 也是这个语义）。
 * 用正则的 `^\*` 也能做到，但字符串操作更不容易被转义规则绊住。
 */
export function normalizedTitle(title: string): string {
  const trimmed = title.trim()
  return (trimmed.startsWith(REQUIRED_HEADER_PREFIX) ? trimmed.slice(REQUIRED_HEADER_PREFIX.length) : trimmed).trim()
}

/**
 * `GET /get-import-template`：导出模板。
 *
 * 表头带 `*` 前缀（必填列）。文件名取 `templateFileName`，工作表名取
 * `templateSheetName`。两条分支：
 *
 * | `customImport` | 列 | 数据行 |
 * | --- | --- | --- |
 * | `false` | **只有** `importColumns`（18 列 / 5 列 / 11 列，见文件头第一节） | **没有** |
 * | `true` | 功能包给的 `templateColumns`（13 列，带自己的标题与下拉） | **一行示例值** |
 *
 * 「示例行」不是装饰：它是**列宽的来源**。JVM 的模板 `*身份证号` 列宽是 5120
 * （= 18 字符 `410***************` + 2），只按标题 `身份证号`（4 字符）算会得 12。
 * 同理 `详细地址` 是 5888。写成「示例行只写单元格、不参与列宽」会让整张模板的
 * 宽度与 JVM 不一致，而那是能一眼看出来的东西（表格一打开就窄了一半）。
 *
 * `_import_options` 是空数据行的隐藏表（见 {@link IMPORT_OPTIONS_SHEET}）：它只在
 * **有列带 options** 时出现（用户的模板有 3 列，角色/岗位的模板有 1 列，
 * 而没有字典列的模型一张都没有）。
 */
export function importTemplate(
  spec: ExcelSpec,
  plan: ExcelPlan,
  options: {
    /** `customImport` 时的列定义（标题 / 必填 / 示例值 / 下拉）。 */
    readonly templateColumns?: readonly TemplateColumn[]
  } = {},
): ExcelFile {
  const fileName = toExcelFileName(spec.templateFileName)
  const columns = options.templateColumns ?? plan.templateColumns.map(planColumnToTemplate)
  const example = columns.map((column) => column.example)
  // 整行示例值都为空 → **不写**示例行（Kotlin `rows.any { it != null }`）。
  const rows: readonly (readonly SheetCell[])[] = example.some((value) => value !== null)
    ? [example]
    : []
  return writeSheetWorkbook(fileName, spec.templateSheetName, columns, rows)
}

/**
 * `PlanColumn` → {@link TemplateColumn}（`customImport = false` 那条分支）。
 *
 * `example` 恒 `null`：契约的 `excel` 段里**没有**示例值这一位，所以非自定义模型
 * 的模板没有示例行 —— 与 JVM 一致（角色的模板 `nrows = 1`，只有表头）。
 */
export function planColumnToTemplate(column: PlanColumn): TemplateColumn {
  return {
    title: column.title,
    required: column.required,
    example: null,
    options: column.options,
  }
}

/**
 * 一张数据表 +（可选）`_import_options` → 工作簿字节。
 *
 * 三处「必须与 JVM 同形」的地方：
 *
 * 1. `_import_options` 的第 i 列 = **第 i 个带 options 的列**，顺序按数据表的列序
 *    （用户模板是 `启用状态` / `所属部门` / `人员角色` → 三列）；
 * 2. 它的**数据从第 1 行开始**（没有表头行），因为 POI 那边直接把选项值从
 *    `(0, optionColumnIndex)` 写起、然后 `setSheetHidden`；
 * 3. 它的列宽不写（JVM 的 `colinfo_map` 里那张表是空的）。
 *
 * 没有列带 options 时**整张表都不写** —— 而不是写一张 0 列的空表：
 * 后者在 Excel 里会报「发现不可读取的内容」。
 */
function writeSheetWorkbook(
  fileName: string,
  sheetName: string,
  columns: readonly TemplateColumn[],
  rows: readonly (readonly SheetCell[])[],
): ExcelFile {
  const titles = columns.map((column) => headerTitleOf(column))
  const dataSheet: SheetSpec = {
    name: sheetName,
    titles,
    rows,
    // 列宽按**不带 `*`** 的标题 + 数据行算（见 `sheetWidthsOf`）。
    widths: columnWidthsOf({ name: sheetName, titles: columns.map((column) => column.title), rows }),
  }
  const optionColumns = columns
    .map((column) => column.options)
    .filter((options) => options.length > 0)
  if (optionColumns.length === 0) {
    return { fileName, bytes: writeWorkbook(fileName, [dataSheet]) }
  }
  const optionRows = Array.from(
    { length: Math.max(...optionColumns.map((options) => options.length)) },
    (_, rowIndex) => optionColumns.map((options) => options[rowIndex] ?? null),
  )
  const optionSheet: SheetSpec = {
    name: IMPORT_OPTIONS_SHEET,
    // 没有表头行 —— 选项值就从第 1 行开始（见本节第 2 条）。
    titles: [],
    rows: optionRows,
    hidden: true,
  }
  return { fileName, bytes: writeWorkbook(fileName, [dataSheet, optionSheet]) }
}

/**
 * `GET /export-excel`：导出数据。
 *
 * 两条分支：
 *
 * | `customExport` | 表头 | 每一行 |
 * | --- | --- | --- |
 * | `false` | `exportColumns` | 按 `readCell` 口径从行里取值（bigint → 字符串、字典 value → label） |
 * | `true` | `exportColumns`（**同上**） | 由调用方的 `projectRow` 给（岗位：4 列，status 是 label） |
 */
export async function exportExcel(
  spec: ExcelSpec,
  plan: ExcelPlan,
  options: {
    readonly conditions: Readonly<Record<string, readonly string[]>>
    readonly rows: ExcelRowSource
    readonly dictionary: ExcelDictionarySnapshot
    /** `customExport` 时由功能包给的投影；其余情况忽略。 */
    readonly projectRow?: (row: Readonly<Record<string, unknown>>) => readonly SheetCell[]
    /**
     * `customImport` 时的模板列 —— **只用来算 `options`**，不改表头、不改行。
     *
     * 这是 `toExportSheetColumns(importSheetColumns)`：导出的 `required` / `options`
     * **取自**模板列（按 `normalizedTitle` 匹配），匹配不到的用自己的。
     * 用户的导出能直接看出这条的作用：`所属部门` / `人员角色` 的表头在模板列里
     * 有对应项，于是这一列带上部门/角色下拉；而 `用户状态` 在模板里叫 `启用状态`
     * （标题不同 → 匹配不到）→ **没有下拉**。实测 JVM 的导出 `_import_options`
     * 正是 2 列（部门 + 角色），不是 3 列。
     */
    readonly templateColumns?: readonly TemplateColumn[]
  },
): Promise<ExcelFile> {
  const fileName = toExcelFileName(spec.fileName)
  const records = await options.rows.list(options.conditions)
  const rows: readonly (readonly SheetCell[])[] = records.map((record) => {
    if (spec.customExport) {
      if (options.projectRow === undefined) {
        throw new Error(`Excel 自定义导出提供器不存在：${spec.fileName}`)
      }
      const projected = options.projectRow(record)
      // `resolveRows` 的判据：投影的列数必须与 `exportColumns` 一致。
      // 少一列的症状在 JVM 上是 `Excel 自定义导出第 N 行字段与元数据不一致`。
      if (projected.length !== plan.exportColumns.length) {
        throw new Error(
          `Excel 自定义导出第 ${rows.length + 1} 行字段与元数据不一致（期望 ${plan.exportColumns.length} 列，实际 ${projected.length} 列）`,
        )
      }
      return projected
    }
    return plan.exportColumns.map((column) => exportCellOf(record, column, options.dictionary))
  })
  const columns = options.templateColumns === undefined
    ? plan.exportColumns.map((column) => planColumnToTemplate(column))
    : withTemplateOptions(plan.exportColumns, options.templateColumns)
  // 导出是**唯一**可能撞上 BIFF8 行数上限的一条（模板最多一行示例、导出是整表），
  // 所以只有这里走带上限判据的包装。见 `writeBoundedWorkbook`。
  return writeBoundedWorkbook(fileName, spec.sheetName, columns, rows)
}

/**
 * `writeSheetWorkbook` 的包装：把 BIFF8 的行数上限翻成本层的 400 语义。
 *
 * `.xls` 一行最多 65536 行（表头占一行 → 数据最多 65535 行）。超了 JVM 是
 * **400** 加 POI 原文 `Invalid row number (65536) outside allowable range (0..65535)`
 * （实测：`GET /infra/api-access-log/export-excel`，该租户 111180 行）。
 *
 * 两边都必须做：
 *
 * - 编码器（`biff.ts`）**抛错**而不是静默回绕 —— 否则写出的是一份坏文件；
 * - 本层把那个错翻成 {@link ExcelValidationError} —— 否则路由层的
 *   `withExcelValidation` 认不出它，客户端拿到 `500 服务器内部错误`。
 *
 * 为什么不干脆在 `biff.ts` 里直接抛 `ExcelValidationError`：那会让纯编码器
 * 依赖 CRUD 语义（`biff.ts` 连"契约"这个词都不认识）。这里的 catch 只有一段，
 * 换来的是「编码器可以单独给命令行导出工具用」。
 */
function writeBoundedWorkbook(
  fileName: string,
  sheetName: string,
  columns: readonly TemplateColumn[],
  rows: readonly (readonly SheetCell[])[],
): ExcelFile {
  try {
    return writeSheetWorkbook(fileName, sheetName, columns, rows)
  } catch (error) {
    if (error instanceof ExcelRowLimitError) {
      throw new ExcelValidationError(error.message)
    }
    throw error
  }
}

/**
 * 导出列 + 模板列的 `required` / `options`（`toExportSheetColumns` 的翻译）。
 *
 * 两条都按**规范化标题**匹配模板列，取不到才用 `exportColumns` 自己的
 * （`required = importColumn?.required ?: column.required`）。
 *
 * 这一位很容易搞反，所以把判据写清楚：契约 `exportColumns[].required` **全是
 * `false`**，而实测 JVM 的导出表头 `*` 前缀与模板**完全一致** ——
 *
 * ```
 * *账号 *姓名 *联系方式 *性别 *身份证号 工号 *入职日期 *民族 *籍贯 现住址
 * 用户状态 *所属部门 *人员角色 创建时间 备注
 * ```
 *
 * 十列带 `*`，其余五列不带，而它们的差别恰好是「模板里有这一列吗」：
 * `工号` / `详细地址` 在模板里 `required = false`；`现住址` / `用户状态` /
 * `创建时间` / `备注` 在模板里**根本没有同名标题**（模板叫 `详细地址` / `启用状态`）。
 * 所以 `*` 只能来自模板匹配 —— 用 `exportColumns` 自己的 `required` 会让 15 列
 * 一个 `*` 都没有，角色/岗位的导出（R3.53/R3.54）也会一起变。
 */
function withTemplateOptions(
  exportColumns: readonly PlanColumn[],
  templateColumns: readonly TemplateColumn[],
): readonly TemplateColumn[] {
  const byTitle = new Map(templateColumns.map((column) => [normalizedTitle(column.title), column]))
  return exportColumns.map((column) => {
    const matched = byTitle.get(normalizedTitle(column.title))
    return {
      title: column.title,
      required: matched?.required ?? column.required,
      example: null,
      options: matched?.options ?? column.options,
    }
  })
}

/**
 * 一个单元格的导出值（`CrudExcelCodec.readCell` 的翻译）。
 *
 * 五条：
 *
 * 1. **属性没被加载 → 空单元格**（`ImmutableObjects.isLoaded` 为假）。在 TS 侧等价于
 *    「这个键在行对象里不存在」—— 与 Jimmer 的「部分投影」同义。
 * 2. 有字典码且值非 null → 字典 **label**；查不到就用原值（`?: value`）。
 * 3. `Long` → 十进制字符串（19 位编号过 `Number` 会丢精度）。
 * 4. `BigDecimal` → `toPlainString()`（不能出现 `1E+3`）。
 * 5. 日期 → `yyyy-MM-dd HH:mm:ss`。
 *
 * 其余原样。`null` 写成空单元格（Kotlin 那边 `values.getOrNull(index)` 给 `null`，
 * `writeValue` 只在非 null 时写，于是也是空）。
 */
export function exportCellOf(
  record: Readonly<Record<string, unknown>>,
  column: PlanColumn,
  dictionary: ExcelDictionarySnapshot,
): SheetCell {
  const name = column.column.propertyName
  if (!(name in record)) {
    return null
  }
  const value = record[name]
  if (value === null || value === undefined) {
    return null
  }
  return dictionaryCellOf(value, column.column.dictionaryCode, dictionary)
}

/**
 * 一个**已知字典码**的值 → 单元格：命中字典给 label，否则回**原值**（`?: value`）。
 *
 * ## 为什么把它单独露出来：回退必须保住**值的类型**
 *
 * 自定义投影（契约 `customExport = true`，岗位 / 角色 / 用户 / 设备）不经过
 * {@link exportCellOf}，自己拼一行 `SheetCell[]`。它们最自然的写法是
 *
 * ```ts
 * const status = String(row.status)                       // ← 这里把 Int 变成了 string
 * dictionary.labelOf('common_status', status) ?? status   // ← 于是回退也回成 string
 * ```
 *
 * 值看上去一样（都显示 `9`），但**格的类型**变了：字典外的 `status = 9` 在
 * JVM（`statusOptions[status.toString()]?.label ?: status`，`?:` 左边是 `String?`
 * 右边是**原始 `Int`**）写成 `NUMBER` 数字格，而上面那种写法写成 `LABELSST`
 * 文本格。Excel 打开看不出任何差别 —— 但数字列变文本列后不能排序、不能求和，
 * 「导出再导入」也走不同分支。
 *
 * 实测（真库对拍，`/system/role/export-excel` 21 行 / `/system/user/export-excel`
 * 216 行）：各有一行因此不同，POI 网格里是 `NUMERIC:9` vs `STRING:9`。
 *
 * 所以判据是：**要用翻字典前的那个值做回退**，不要用它的字符串形式。
 */
export function dictionaryCellOf(
  value: unknown,
  dictionaryCode: string | null,
  dictionary: ExcelDictionarySnapshot,
): SheetCell {
  if (dictionaryCode !== null) {
    const label = dictionary.labelOf(dictionaryCode, String(value))
    if (label !== null) {
      return label
    }
  }
  return plainCellOf(value)
}

/**
 * 非字典值 → 单元格（`readCell` 的「其余原样」那半边）。
 *
 * 三条与 JVM 逐条对齐：`Long`/`BigInt` → 十进制字符串（过 `Number` 会丢精度）、
 * `BigDecimal` → `toPlainString()`（不能出现 `1E+3`）、日期 → `yyyy-MM-dd HH:mm:ss`。
 * 其余原样 —— 关键是 **`number` 仍然是 `number`**，不做 `String()` 归一。
 */
export function plainCellOf(value: unknown): SheetCell {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (value instanceof Date) {
    return dateTimeTextOf(value)
  }
  // `bigint`（19 位编号）：直接给字符串，不经 `Number`。
  if (typeof value === 'bigint') {
    return value.toString()
  }
  return String(value)
}

/** `yyyy-MM-dd HH:mm:ss`（本地墙钟，与平台其余时间列同口径）。 */
export function dateTimeTextOf(value: Date): string {
  return dateTimeTextOfDate(value) ?? ''
}

/** 表头文本：必填列加 `*` 前缀（`CrudExcelSheetColumn.required`）。 */
function headerTitle(column: PlanColumn): string {
  return column.required ? `${REQUIRED_HEADER_PREFIX}${column.title}` : column.title
}

/** 同上，`TemplateColumn` 那一侧（两条分支的表头拼法必须是同一处）。 */
function headerTitleOf(column: TemplateColumn): string {
  return column.required ? `${REQUIRED_HEADER_PREFIX}${column.title}` : column.title
}

/**
 * 列宽：**按不带 `*` 的标题**算，与 Kotlin `calculateColumnWidth` 逐字对齐。
 *
 * ```kotlin
 * val contentWidth = rows.take(200).mapNotNull { it.getOrNull(i)?.toString() }
 *     .fold(column.title.displayWidth()) { cur, v -> maxOf(cur, v.displayWidth()) }
 * val characters = (contentWidth + 2).coerceIn(12, 40)
 * ```
 *
 * 关键在 `column.title` —— 那是 `CrudExcelColumn.title`（`编码`），不是写进单元格的
 * `*编码`。`*` 只在 `writeRows` 里拼（`REQUIRED_HEADER_PREFIX + column.title`）。
 *
 * 这一位差 1 个字符宽度时**看不出来**（表格照样能打开），所以容易被当成"没对齐"
 * 而放过。实测证据：角色导出的 `*状态（0: 关闭, 1: 开启）` 在 JVM 上是
 * `6656/256 = 26` 字符（= 标题 24 + 2），而按带 `*` 的标题算会得到 27（6912）。
 * 岗位的导出/模板同一列也是 6656，两处同源。
 */
function sheetWidthsOf(
  columns: readonly PlanColumn[],
  rows: readonly (readonly SheetCell[])[],
): readonly number[] {
  return columnWidthsOf({ name: 'sheet', titles: columns.map((column) => column.title), rows })
}

/**
 * `POST /import`：解析 + 校验 + 强转 + 落库。
 *
 * 判据顺序见文件头第二节。返回值是**受影响行数**（裸数字，不是信封里的对象）。
 *
 * ## `customImport` 与通用路径的三处差别
 *
 * | | 通用（`customImport = false`） | 自定义（`true`） |
 * | --- | --- | --- |
 * | 列 | 契约 `importColumns` | 功能包给的 `templateColumns`（标题/必填/下拉） |
 * | 表头不匹配的文案 | `Excel 表头与当前实体不匹配` | `Excel 表头与当前导入模板不匹配` |
 * | 0 数据行 | **回 0**，不写库 | 交给 `sink`（用户模型要抛 `1002003004 导入用户数据不能为空！`） |
 *
 * 第二行不是笔误：JVM 上这两句话分属两个实现
 * （`CrudExcelCodec` 与 `CrudExcelRowReader`），实测同一个坏表头在
 * `/system/role/import` 与 `/system/user/import` 上**报的不是同一句**。
 *
 * 第三行同源：`PersistentCrudExcelOperations.import` 在通用路径上先
 * `codec.readEntities`（0 行 → `importRows(emptyList)` → 0）；而自定义路径把
 * `readCrudExcelRows` 的结果直接交给 SPI，用户的 `importRows` 第一句就是
 * 「行数为空 → 抛业务码」。
 */
export async function importExcel(
  spec: ExcelSpec,
  options: {
    readonly bytes: Uint8Array
    readonly updateSupport: boolean
    readonly dictionary: ExcelDictionarySnapshot
    readonly sink: ExcelRowSink
    /**
     * `customImport` 时的自定义模板列。给了它就走「自定义模板」那三条分支
     * （见本函数的表），**不给**才按契约 `importColumns` 走通用路径。
     */
    readonly templateColumns?: readonly TemplateColumn[]
  },
): Promise<number> {
  if (options.bytes.length === 0) {
    throw new ExcelValidationError(EXCEL_EMPTY_MESSAGE)
  }
  const custom = options.templateColumns !== undefined
  const columns: readonly PlanColumn[] = options.templateColumns === undefined
    ? spec.importColumns.map((column) => ({
      column,
      title: column.title,
      required: column.required,
      options: column.dictionaryCode === null ? [] : options.dictionary.labels(column.dictionaryCode),
      description: column.description,
    }))
    : options.templateColumns.map((column) => templateColumnToPlan(column))
  let content: SheetContent
  try {
    content = readWorkbookSheet(options.bytes)
  } catch (cause) {
    // `readWorkbookSheet` 已经把「解析失败」统一成契约文案；这里只把它翻成 400。
    throw new ExcelValidationError(cause instanceof Error ? cause.message : EXCEL_EMPTY_MESSAGE)
  }
  const parsed = readValidatedRows(
    content,
    columns,
    custom ? CUSTOM_IMPORT_MISMATCH_MESSAGE : 'Excel 表头与当前实体不匹配',
  )
  const records = parsed.map((row) => convertRow(row.values, columns, options.dictionary))
  if (records.length === 0 && !custom) {
    // 空模板（没有数据行）→ 0，不写库。JVM 实测 `{"code":0,"data":0}`。
    return 0
  }
  // 行号与 `records` 同序（`parsed` 与 `records` 是一次 `map`，没有过滤）。
  return await options.sink.insert(
    records,
    options.updateSupport,
    parsed.map((row) => row.rowNumber),
  )
}

/**
 * 自定义模板的「表头不匹配」文案。
 *
 * 与通用路径那句**差四个字**（`当前导入模板` vs `当前实体`），而这是 JVM 的实测原话：
 * `CrudExcelRowReader.readCrudExcelRows` 显式传 `"Excel 表头与当前导入模板不匹配"`，
 * 通用那条在 `CrudExcelCodec` 里写的是 `"Excel 表头与当前实体不匹配"`。
 * 别为了「统一文案」把这两句合成一句 —— 前端有按文案做的提示分支。
 */
export const CUSTOM_IMPORT_MISMATCH_MESSAGE = 'Excel 表头与当前导入模板不匹配'

/**
 * {@link TemplateColumn} → {@link PlanColumn}。
 *
 * 自定义模板的列**没有契约列**（`ExcelColumnSpec`）：`convertRow` 按
 * `column.propertyName` 写键、按 `type` / `format` / `dictionaryCode` 强转，而自定义
 * 模板的东西全在功能包里（键是哪个属性、要不要强转都由它的 `sink` 决定）。
 *
 * 所以这里造一个「文本列」：`propertyName` 就是**标题**（与 `readValidatedRows`
 * 产出的键一致），`type = 'string'` / `format = null` / `dictionaryCode = null` ——
 * 于是 `convertRow` 只做「按标题取值 + 原样透传」，字典归一等判据由功能包自己按
 * 自己的顺序做（用户的顺序是 status → sex → dept → role → username…，
 * **不是**按列序，那个顺序只有它自己知道）。
 */
function templateColumnToPlan(column: TemplateColumn): PlanColumn {
  return {
    column: {
      propertyName: column.title,
      title: column.title,
      required: column.required,
      type: 'string',
      format: null,
      dictionaryCode: null,
      description: null,
    },
    title: column.title,
    required: column.required,
    options: column.options,
    description: null,
  }
}

/** 一行解析结果：`{ rowNumber, values: 标题 → 文本 }`。 */
interface ParsedRow {
  readonly rowNumber: number
  readonly values: ReadonlyMap<string, string>
}

/**
 * `readValidatedRows` 的逐字翻译（四条判据，顺序不可换）。
 *
 * 细节三条：
 *
 * - 表头**去 `*` 后**才比较（`headers.mapValues { trim().removePrefix("*") }`），
 *   于是 `*编码` 与 `编码` 都能匹配到 `编码` 这一列；
 * - `knownTitles` 是**规范化后**的标题集合（`ExcelColumnSpec.title` 本身不带 `*`）；
 * - 空行判定是「**所有**单元格 trim 后都空」，一条有值的行不会因为「值都在未知列」
 *   而被跳过 —— 那条走的是「必填单元格为空」。
 */
export function readValidatedRows(
  content: SheetContent,
  columns: readonly PlanColumn[],
  mismatchMessage: string,
): readonly ParsedRow[] {
  const knownTitles = new Set(columns.map((column) => normalizedTitle(column.title)))
  const requiredTitles = new Set(
    columns.filter((column) => column.required).map((column) => normalizedTitle(column.title)),
  )

  const headers = new Map<number, string>()
  for (const [index, raw] of content.headers) {
    headers.set(index, normalizedTitle(raw))
  }
  const duplicates = duplicateTitles(headers)
  if (duplicates.length > 0) {
    throw new ExcelValidationError(`Excel 表头重复：${duplicates.join(', ')}`)
  }
  const titlesByIndex = new Map<number, string>()
  for (const [index, title] of headers) {
    if (knownTitles.has(title)) {
      titlesByIndex.set(index, title)
    }
  }
  if (titlesByIndex.size === 0) {
    throw new ExcelValidationError(mismatchMessage)
  }
  const presentTitles = new Set(headers.values())
  const missingHeaders = [...requiredTitles].filter((title) => !presentTitles.has(title))
  if (missingHeaders.length > 0) {
    throw new ExcelValidationError(`Excel 缺少必填表头：${missingHeaders.join(', ')}`)
  }

  const rows: ParsedRow[] = []
  for (const row of content.rows) {
    const values = new Map<string, string>()
    for (const [index, raw] of row.values) {
      const value = raw.trim()
      if (value.length === 0) {
        continue
      }
      const title = titlesByIndex.get(index)
      if (title !== undefined) {
        values.set(title, value)
      }
    }
    if (values.size === 0) {
      continue
    }
    const missingValues = [...requiredTitles].filter((title) => !values.has(title))
    if (missingValues.length > 0) {
      throw new ExcelValidationError(
        `Excel 第${row.rowNumber}行必填字段不能为空：${missingValues.join(', ')}`,
      )
    }
    rows.push({ rowNumber: row.rowNumber, values })
  }
  return rows
}

/** 表头里出现多次的标题（`groupBy { it }.eachCount().filter { > 1 }`）。 */
function duplicateTitles(headers: ReadonlyMap<number, string>): readonly string[] {
  const counts = new Map<string, number>()
  for (const title of headers.values()) {
    if (title.length === 0) {
      // 空表头（`<c>` 存在但无文本）不参与重复判定 —— Kotlin 那边是
      // `filter(String::isNotEmpty)`。
      continue
    }
    counts.set(title, (counts.get(title) ?? 0) + 1)
  }
  return [...counts.entries()].filter(([, count]) => count > 1).map(([title]) => title)
}

/**
 * 一行文本 → 落库值（`CrudExcelCodec.putConverted` 的翻译）。
 *
 * 强转按契约的 `type` / `format` 分派：
 *
 * | `type` / `format` | 强转 | 失败文案 |
 * | --- | --- | --- |
 * | `string` | 原样（已 trim） | — |
 * | `integer` + `int32` | `Number`，必须 int32 范围内 | `Excel 列 X 必须是整数` |
 * | `integer` + `int64` | 十进制字符串（**不经 `Number`**，19 位会丢精度） | `Excel 列 X 必须是整数` |
 * | `boolean` | `true/false/1/0` | `Excel 列 X 必须是 true、false、1 或 0` |
 * | `string` + `date` | `yyyy-MM-dd`（`/` 当 `-`） | `Excel 列 X 必须是 yyyy-MM-dd` |
 * | `string` + `date-time` | `yyyy-MM-dd HH:mm:ss` | `Excel 列 X 必须是 yyyy-MM-dd HH:mm:ss` |
 *
 * 字典列的**归一在前、强转在后**：`状态=关闭` → `0` → `Number(0)`。顺序反了会
 * 让「中文标签」先撞上整数强转。
 */
export function convertRow(
  values: ReadonlyMap<string, string>,
  columns: readonly PlanColumn[],
  dictionary: ExcelDictionarySnapshot,
): Readonly<Record<string, unknown>> {
  const record: Record<string, unknown> = {}
  for (const column of columns) {
    const raw = values.get(normalizedTitle(column.title))
    if (raw === undefined) {
      continue
    }
    const dictionaryCode = column.column.dictionaryCode
    const value = dictionaryCode === null ? raw.trim() : dictionary.normalize(dictionaryCode, raw, column.title)
    record[column.column.propertyName] = convertValue(value, column)
  }
  return record
}

/** 见 {@link convertRow} 的表。 */
export function convertValue(value: string, column: PlanColumn): unknown {
  const { type, format } = column.column
  if (type === 'integer') {
    if (format === 'int64') {
      if (!/^[+-]?\d+$/.test(value)) {
        throw new ExcelValidationError(`Excel 列 ${column.title} 必须是整数`)
      }
      // 19 位编号必须保持字符串，交给写库层按 bigint 绑参（`legacyBodyLong` 同口径）。
      return value.startsWith('+') ? value.slice(1) : value
    }
    if (!/^[+-]?\d+$/.test(value)) {
      throw new ExcelValidationError(`Excel 列 ${column.title} 必须是整数`)
    }
    const parsed = Number(value)
    if (!Number.isSafeInteger(parsed) || parsed < -2147483648 || parsed > 2147483647) {
      throw new ExcelValidationError(`Excel 列 ${column.title} 必须是整数`)
    }
    return parsed
  }
  if (type === 'boolean') {
    const lower = value.trim().toLowerCase()
    if (lower === 'true' || lower === '1') {
      return true
    }
    if (lower === 'false' || lower === '0') {
      return false
    }
    throw new ExcelValidationError(`Excel 列 ${column.title} 必须是 true、false、1 或 0`)
  }
  if (format === 'date') {
    const normalized = value.replace(/\//g, '-')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
      throw new ExcelValidationError(`Excel 列 ${column.title} 必须是 yyyy-MM-dd`)
    }
    return normalized
  }
  if (format === 'date-time') {
    // 接受 `yyyy-MM-dd HH:mm:ss` 与 ISO 的 `T` 分隔（Excel 里手填两种都有）。
    const normalized = value.replace('T', ' ')
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(normalized)) {
      throw new ExcelValidationError(`Excel 列 ${column.title} 必须是 yyyy-MM-dd HH:mm:ss`)
    }
    return normalized
  }
  return value
}

/** 模板列的列宽（导出给用例断言用；`SheetSpec` 没写 `widths` 时按这套算）。 */
export function templateWidthsOf(plan: ExcelPlan): readonly number[] {
  return sheetWidthsOf(plan.templateColumns, [])
}
