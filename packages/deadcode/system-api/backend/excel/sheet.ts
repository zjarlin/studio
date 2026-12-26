/**
 * **工作表形状**：读写两侧共用的中间表示。
 *
 * 这是「Excel 文件」与「CRUD 语义」之间那一层：上层的 `operations.ts` 只认这里的
 * 两个类型，既不知道 BIFF8 也不知道 SpreadsheetML。三处受益：
 *
 * 1. `.xls` 与 `.xlsx` 两条编解码路径产出**同一个**形状 —— 于是「导入 .xls 与 .xlsx
 *    行为一致」是结构保证，不是两份实现的巧合；
 * 2. 用例可以直接喂一个 `SheetContent` 断言读侧判据，不需要先造二进制；
 * 3. 「单元格值」的归一（数字、日期、布尔）只有一处，读侧不必各自处理。
 *
 * ## 两个形状不对称，故意的
 *
 * | 方向 | 类型 | 键 | 值 |
 * | --- | --- | --- | --- |
 * | 读 | {@link SheetContent} | **列下标** | **字符串**（已按 `DataFormatter` 口径格式化） |
 * | 写 | {@link SheetSpec} | 列序 | `string \| number \| boolean \| null` |
 *
 * 读侧用列下标当键，是照抄 Kotlin `ExcelSheetContent(headers: Map<Int, String>, …)`：
 * 上传的文件里表头可能与契约**不完全一致**（少列、多列、顺序不同、带 `*` 前缀），
 * 用「表头文本」当键会在解析阶段就要求一致，而判据（`Excel 表头与当前实体不匹配`）
 * 必须发生在 `operations.ts` 里，才能给出**契约规定的那句话**。
 */

/** 读侧：一行的单元格文本，键是**列下标**（0 起）。 */
export interface SheetRow {
  /** Excel 里的行号，**1 起**（表头是第 1 行，第一条数据是第 2 行）。 */
  readonly rowNumber: number
  readonly values: ReadonlyMap<number, string>
}

/** 读侧：第一张工作表的内容。 */
export interface SheetContent {
  readonly headers: ReadonlyMap<number, string>
  readonly rows: readonly SheetRow[]
}

/**
 * 一张工作表：名字 + 可见性 + 内容（`readWorkbookSheets` 的产物）。
 *
 * 为什么单独一个类型而不是「给 `SheetContent` 加字段」：读侧**第一张**表的
 * 那个入口（`readWorkbookSheet`）是导入判据用的，它不该知道「名字」与
 * 「隐藏」—— 那两件事只对「翻一整个工作簿」的调用方有意义（模板的
 * `_import_options` 断言、导出形状核对）。
 */
export interface WorkbookSheet {
  readonly name: string
  /** `true` = hidden 或 very-very hidden（BIFF8 `hsState` / OOXML `state`）。 */
  readonly hidden: boolean
  readonly content: SheetContent
}

/** 写侧：一个单元格的值。`null` 与 `undefined` 都写成空单元格。 */
export type SheetCell = string | number | boolean | null | undefined

/** 写侧：一张工作表。 */
export interface SheetSpec {
  readonly name: string
  /** 表头原文（调用方已经决定好要不要带 `*` 前缀）。 */
  readonly titles: readonly string[]
  readonly rows: readonly (readonly SheetCell[])[]
  /** 列宽（字符数）；缺省按表头与内容的显示宽度算（见 `columnWidthsOf`）。 */
  readonly widths?: readonly number[]
  /**
   * 隐藏这张表（BIFF8 `BOUNDSHEET.grbit` 低字节 = 1 / OOXML `state="hidden"`）。
   *
   * 只有一个用它的地方：模板与导出附带的 `_import_options` —— 那是给
   * `DV`（数据校验 + named range）读的下拉源，人看不见。POI 侧是
   * `workbook.setSheetHidden(getSheetIndex(sheet), true)`。
   *
   * 不复刻「very hidden」（`grbit = 2`）：POI 的 `setSheetHidden(…, true)` 写的
   * 就是 1，两者在 Excel 的「取消隐藏」菜单里差别只在 extreme（那一档连菜单项
   * 都没有）。实测 JVM 的 `_import_options` 是 `grbit = 0x0001`。
   */
  readonly hidden?: boolean
  /**
   * 表头行之外**不写**任何样式。
   *
   * Kotlin 侧的表头是「深蓝底白字粗体 + 必填列红字 + 批注 + 下拉 + 冻结窗格 +
   * 自动筛选」。这些在 TS 侧**不复刻**（台账记「有意偏离」）：它们是给人看的，
   * 不进契约 —— 契约只规定文件名、Content-Type、工作表名、表头与单元格值。
   * 复刻它们的代价是几万字节的 OLE 绘图结构与 DV 记录，而收益是零个契约断言。
   */
}

/** 数字单元格的显示宽度（列宽估算用）。 */
export function displayWidthOf(text: string): number {
  let width = 0
  for (const character of text) {
    width += (character.codePointAt(0) ?? 0) > 127 ? 2 : 1
  }
  return width
}

/**
 * 列宽（字符数）：`Kotlin calculateColumnWidth` 的同一条判据。
 *
 * `max(表头, 前 200 行内容) + 2`，钳在 `[12, 40]`。抽样 200 行是为了
 * 「一万行导出时列宽计算不成为瓶颈」，而钳上界是因为超过 40 字符的列
 * 在屏幕上已经宽到没法用。
 */
export function columnWidthsOf(spec: SheetSpec): readonly number[] {
  return spec.titles.map((title, index) => {
    let widest = displayWidthOf(title)
    for (const row of spec.rows.slice(0, 200)) {
      const value = row[index]
      if (value === null || value === undefined) {
        continue
      }
      widest = Math.max(widest, displayWidthOf(String(value)))
    }
    return Math.min(40, Math.max(12, widest + 2))
  })
}

/** 把字节按扩展名（或内容魔术字节）交给对应的解码器 —— 见 `workbook.ts`。 */
export const XLS_EXTENSION = '.xls'
export const XLSX_EXTENSION = '.xlsx'
