/**
 * 契约里的 **`excel` 段**：把 `lowcode_runtime_contract.route_config.excel` 还原成
 * 运行时可用的导出/导入规格。
 *
 * ## 为什么单独一个文件，而不是塞进 `lowcode-contract.ts`
 *
 * `lowcode-contract.ts` 只认**校验器**会读的那几位（`required` / `createWritable` /
 * `maxLength`…），它刻意把 `excel` / `queryFields` / `tree` 标成 `unknown`：
 * 「声明一个用不到的强类型，会让契约里加字段变成一次假的编译失败」。
 *
 * 现在 `excel` 用到了，于是**在这里**给它一份强类型 —— 而不是回去把那个文件的
 * 注释推翻。两份投影各自只认自己关心的字段，这恰好是它当初的设计意图。
 *
 * ## 列的标题怎么来（容易错的一处）
 *
 * 契约里 `importColumns[0]` 的 `description` 是 `"编码。"`（带句号），而 Excel 表头
 * 里是 `编码`（不带）。Kotlin `LowcodeSchemaProperty.excelTitle()` 的规则是：
 *
 * ```
 * description 的第一个行 → trim → 去掉结尾的「。」→ 非空就用它，否则用属性名
 * ```
 *
 * 所以标题**不是** `description` 原文，也**不是**属性名。写错这一位，症状是
 * 「导出的表头是 `编码。`，导入时按 `编码` 匹配不上」—— 两端各自报不同的错。
 *
 * ## `customImport` / `customExport` 是**互斥开关**，不是提示
 *
 * - `customExport = true` → 导出**不走**通用投影，而走该模型自己的
 *   `CrudExcelExportSpi`（岗位的 `PostExcelExportImpl`：4 列、status 用字典 label）。
 * - `customImport = true` → 导入走该模型的 `CrudExcelImportSpi`（自定义模板 + 自己的
 *   行校验）。本仓目前只有 `iotDevice` / `systemUser` 两个模型是 `true`，
 *   它们不在本轮范围（见台账）。
 *
 * ### 但 `customExport = true` 时，**列仍然要用 `exportColumns`**
 *
 * 这一点很容易搞反：`CrudExcelCodec` 在构造时就 `resolveColumns`，而
 * `customExport` 为真时它把 `exportColumns` 置空（「不进通用投影」）。可是
 * `PersistentCrudExcelOperations.export()` 里的 `exportSheetColumns` 仍然是
 * `spec.exportColumns.toExportSheetColumns(...)` —— 也就是说**表头来自契约**，
 * 只有**每一行的取值**来自 SPI。
 *
 * 于是岗位的导出表头是契约里 `exportColumns` 的四个标题（编码/名称/顺序/状态…），
 * 而 `PostExcelExportImpl` 给的行也是四列 —— 两边必须列数一致，否则 `resolveRows`
 * 会抛「字段与元数据不一致」。这正是 `resolveRows` 存在的原因。
 */

/** 契约里的一列。 */
export interface ExcelColumnSpec {
  /** 模型属性名（驼峰）。 */
  readonly propertyName: string
  /** Excel 表头文本（**已**按 `excelTitle()` 算过）。 */
  readonly title: string
  readonly required: boolean
  /** 契约的类型名（`string` / `integer` / `boolean` / …）；强转按它分派。 */
  readonly type: string
  /** `int32` / `int64` / `date-time` 等；只用于错误文案与日期格式。 */
  readonly format: string | null
  /** 字典码；非空时这一列**导入按标签归一、导出按标签替换**。 */
  readonly dictionaryCode: string | null
  readonly description: string | null
}

/** 一个模型的 Excel 能力。 */
export interface ExcelSpec {
  readonly importEnabled: boolean
  readonly exportEnabled: boolean
  /** 导出的文件名（`post.xls`）。 */
  readonly fileName: string
  /** 模板的文件名（`Post导入模板.xls`）。 */
  readonly templateFileName: string
  /** 导出用的工作表名。 */
  readonly sheetName: string
  /** 模板用的工作表名。 */
  readonly templateSheetName: string
  readonly importColumns: readonly ExcelColumnSpec[]
  readonly exportColumns: readonly ExcelColumnSpec[]
  readonly customImport: boolean
  readonly customExport: boolean
}

/** `route_config` 里没有 `excel` 段（= 这个模型没有 Excel 能力）。 */
export function excelSpecOf(route: Readonly<Record<string, unknown>>): ExcelSpec | null {
  const raw = route.excel
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) {
    return null
  }
  const source = raw as Readonly<Record<string, unknown>>
  const importColumns = columnsOf(source.importColumns)
  const exportColumns = columnsOf(source.exportColumns)
  const sheetName = textOf(source.sheetName) ?? 'data'
  const importEnabled = boolOf(source.importEnabled)
  const exportEnabled = boolOf(source.exportEnabled)
  if (!importEnabled && !exportEnabled) {
    return null
  }
  return {
    importEnabled,
    exportEnabled,
    fileName: textOf(source.fileName) ?? 'download.xlsx',
    templateFileName: textOf(source.templateFileName) ?? 'download.xlsx',
    sheetName,
    // 契约里 `templateSheetName` 绝大多数与 `sheetName` 相同；缺省时**继承**它
    // （Kotlin `CrudExcelSpec.templateSheetName: String = sheetName`）。
    templateSheetName: textOf(source.templateSheetName) ?? sheetName,
    importColumns,
    exportColumns,
    customImport: boolOf(source.customImport),
    customExport: boolOf(source.customExport),
  }
}

function columnsOf(raw: unknown): readonly ExcelColumnSpec[] {
  if (!Array.isArray(raw)) {
    return []
  }
  return raw.flatMap((item) => {
    if (item === null || typeof item !== 'object') {
      return []
    }
    const source = item as Readonly<Record<string, unknown>>
    const propertyName = textOf(source.name)
    if (propertyName === null) {
      return []
    }
    const description = textOf(source.description)
    return [{
      propertyName,
      title: excelTitleOf(description, propertyName),
      required: boolOf(source.required),
      type: textOf(source.type) ?? 'string',
      format: textOf(source.format),
      dictionaryCode: textOf(source.dictionaryCode),
      description,
    }]
  })
}

/**
 * `LowcodeSchemaProperty.excelTitle()`：见文件头。
 *
 * 「去尾一个句号」只去**一个**：`"顺序。。"` 会变成 `"顺序。"` —— 与 Kotlin 的
 * `removeSuffix("。")` 完全一致（它也只去一个）。
 */
export function excelTitleOf(description: string | null, propertyName: string): string {
  const firstLine = description?.split('\n')[0]?.trim() ?? ''
  const withoutPeriod = firstLine.endsWith('。') ? firstLine.slice(0, -1) : firstLine
  return withoutPeriod.length > 0 ? withoutPeriod : propertyName
}

/**
 * `CrudExcelCodec.toExcelFileName()`：补默认扩展名。
 *
 * 空白 → `download.xlsx`；已有 `.xls` / `.xlsx`（大小写不敏感）原样；其余补 `.xlsx`。
 * 这个函数决定 `Content-Disposition` 里的文件名，也决定**容器类型**
 * （`writeWorkbook` 按后缀选 BIFF8 还是 ZIP），两边必须同源。
 */
export function toExcelFileName(name: string): string {
  const normalized = name.trim()
  if (normalized.length === 0) {
    return 'download.xlsx'
  }
  const lower = normalized.toLowerCase()
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    return normalized
  }
  return `${normalized}.xlsx`
}

function textOf(value: unknown): string | null {
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  return null
}

function boolOf(value: unknown): boolean {
  return value === true
}
