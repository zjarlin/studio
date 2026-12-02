/**
 * `.xlsx`（SpreadsheetML + ZIP）**读写**。
 *
 * ## 写：为什么是「最小但正确」而不是「尽量像 Excel」
 *
 * Excel 打开一个 xlsx 需要的最小文件集合是五个：
 *
 * ```
 * [Content_Types].xml │ _rels/.rels │ xl/workbook.xml
 * xl/_rels/workbook.xml.rels │ xl/worksheets/sheetN.xml
 * ```
 *
 * `styles.xml` 不是必须的（不引用样式的单元格合法），但**列宽**要写进
 * `<cols>`、冻结窗格要写进 `<sheetView><pane>`，这两样都在 sheet XML 里，
 * 不需要 styles。所以这里产出六个文件（含 `styles.xml` 只为让 `xlrd` / openpyxl
 * 不报警告）。
 *
 * ## 与 `.xls` 侧的两处刻意不同
 *
 * | 项 | `.xls`（BIFF8） | `.xlsx` |
 * | --- | --- | --- |
 * | 字符串 | `SST`（共享表，工作簿级） | **`inlineStr`**（每格自带） |
 *
 * 用 `inlineStr` 的理由：共享表要维护「工作簿级的唯一字符串表 + 全部 `t="s"` 索引」，
 * 而导入侧的判据只看文本；一次导出的行数与列数都不大，`inlineStr` 省掉一整层
 * 状态且不会写错索引。代价是文件大 ~30%，可接受。
 *
 * ## 读：一张表、按 `DataFormatter` 口径给文本
 *
 * 读侧要处理 Excel 的三种字符串形态（`t="s"` 共享表 / `t="inlineStr"` /
 * `t="str"` 公式结果）、数字（`<v>10</v>` 或 `<v>10.0</v>`）、布尔，以及
 * **稀疏行**（`<row r="5">` 中间跳过的行号）。稀疏是真的：Excel 删行后不会重排
 * `r`，按「第 N 个 `<row>` 元素」算行号会整体错位。
 */
import {
  columnWidthsOf,
  type SheetCell,
  type SheetContent,
  type SheetRow,
  type SheetSpec,
  type WorkbookSheet,
} from './sheet.ts'
import {
  childOf,
  childrenOf,
  encodeXmlAttribute,
  encodeXmlText,
  findDescendant,
  parseXml,
  type XmlElement,
} from './xml.ts'
import { readZip, writeZip, zipEntryOf } from './zip.ts'
import { utf8 } from './bytes.ts'

const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

/** `1 → A`、`27 → AA`。 */
export function columnNameOf(index: number): string {
  let value = index
  let out = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    out = String.fromCharCode(65 + remainder) + out
    value = Math.floor((value - 1) / 26)
  }
  return out
}

/** `A1 → { row: 0, column: 0 }`；坏引用回 `null`。 */
export function cellReferenceOf(reference: string): { row: number; column: number } | null {
  const match = /^([A-Z]+)(\d+)$/.exec(reference.replace(/\$/g, '').toUpperCase())
  if (match === null) {
    return null
  }
  const letters = match[1] ?? ''
  const digits = match[2] ?? ''
  let column = 0
  for (const character of letters) {
    column = column * 26 + (character.charCodeAt(0) - 64)
  }
  return { row: Number(digits) - 1, column: column - 1 }
}

/** 写一个 workbook（`.xlsx` 字节）。 */
export function writeXlsx(sheets: readonly SheetSpec[]): Uint8Array {
  if (sheets.length === 0) {
    throw new Error('Excel 至少要有一张工作表')
  }
  const files = [
    { name: '[Content_Types].xml', data: utf8(contentTypesXml(sheets.length)) },
    { name: '_rels/.rels', data: utf8(rootRelsXml()) },
    { name: 'xl/workbook.xml', data: utf8(workbookXml(sheets)) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8(workbookRelsXml(sheets.length)) },
    { name: 'xl/styles.xml', data: utf8(stylesXml()) },
    ...sheets.map((sheet, index) => ({
      name: `xl/worksheets/sheet${index + 1}.xml`,
      data: utf8(sheetXml(sheet)),
    })),
  ]
  return writeZip(files)
}

function contentTypesXml(sheetCount: number): string {
  const overrides = Array.from({ length: sheetCount }, (_, index) =>
    `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join('')
  return `${XML_DECLARATION}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + overrides
    + '</Types>'
}

function rootRelsXml(): string {
  return `${XML_DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
    + '</Relationships>'
}

function workbookXml(sheets: readonly SheetSpec[]): string {
  const entries = sheets
    .map((sheet, index) =>
      `<sheet name="${encodeXmlAttribute(sheet.name)}" sheetId="${index + 1}"`
      + `${sheet.hidden === true ? ' state="hidden"' : ''} r:id="rId${index + 1}"/>`,
    )
    .join('')
  return `${XML_DECLARATION}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${entries}</sheets></workbook>`
}

function workbookRelsXml(sheetCount: number): string {
  const sheetRels = Array.from({ length: sheetCount }, (_, index) =>
    `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
  ).join('')
  return `${XML_DECLARATION}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + sheetRels
    + `<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
    + '</Relationships>'
}

/**
 * 最小 `styles.xml`：两个 `cellXfs`（0 = 默认、1 = 表头粗体）。
 *
 * `count` 与 `cellXfs` 的实际条目数必须一致 —— Excel 按 `s` 属当下标取值，
 * 少了就是不存在的样式索引，打开时报「发现不可读取的内容」。
 */
function stylesXml(): string {
  return `${XML_DECLARATION}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + '<fonts count="2"><font><sz val="11"/><name val="宋体"/></font><font><b/><sz val="11"/><name val="宋体"/></font></fonts>'
    + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '</styleSheet>'
}

/** 一张表 → `sheetN.xml`。 */
function sheetXml(sheet: SheetSpec): string {
  const widths = sheet.widths ?? columnWidthsOf(sheet)
  // 表头占一行；`titles` 为空是「没有表头行」（`_import_options` 那张就是），
  // 数据从第 1 行开始。行号偏移只有这一处，两处必须同源。
  const firstDataRow = sheet.titles.length === 0 ? 0 : 1
  const columnCount = Math.max(
    1,
    sheet.titles.length,
    ...sheet.rows.map((row) => row.length),
  )
  const lastRow = Math.max(1, sheet.rows.length + firstDataRow)
  const parts: string[] = [XML_DECLARATION]
  parts.push('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">')
  parts.push(`<dimension ref="A1:${columnNameOf(columnCount)}${lastRow}"/>`)
  // 冻结窗格只在有表头行时有意义（没有表头还冻结会冻住第一条数据）。
  parts.push(firstDataRow === 1
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>')
  parts.push('<sheetFormatPr defaultRowHeight="15"/>')
  parts.push('<cols>')
  widths.forEach((width, index) => {
    parts.push(`<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`)
  })
  parts.push('</cols>')
  parts.push('<sheetData>')
  if (sheet.titles.length > 0) {
    parts.push(`<row r="1">${sheet.titles.map((title, index) => stringCell(`${columnNameOf(index + 1)}1`, title, 1)).join('')}</row>`)
  }
  sheet.rows.forEach((row, rowIndex) => {
    const excelRow = rowIndex + 1 + firstDataRow
    const cells = row
      .map((cell, column) => cellXmlOf(cell, `${columnNameOf(column + 1)}${excelRow}`))
      .join('')
    if (cells.length > 0) {
      parts.push(`<row r="${excelRow}">${cells}</row>`)
    }
  })
  parts.push('</sheetData>')
  parts.push('</worksheet>')
  return parts.join('')
}

function cellXmlOf(cell: SheetCell, reference: string): string {
  /**
   * `null` 与 `''` 不是同一件事 —— 判据与 `biff.ts` 里 `encodeSheetBody()`
   * 那段注释同源：POI 对 `null` 不写 `<c>`、对空串写一个空的 `<is><t>`。
   * 两者合并的症状是「整行消失」（七个可导出列全空串的产品行）与
   * 「同一列在两边形状不同」，都只在导出里现形。
   */
  if (cell === null || cell === undefined) {
    return ''
  }
  if (typeof cell === 'number' && Number.isFinite(cell)) {
    return `<c r="${reference}"><v>${cell}</v></c>`
  }
  if (typeof cell === 'boolean') {
    return `<c r="${reference}" t="b"><v>${cell ? 1 : 0}</v></c>`
  }
  return stringCell(reference, String(cell), 0)
}

function stringCell(reference: string, text: string, styleId: number): string {
  const style = styleId === 0 ? '' : ` s="${styleId}"`
  return `<c r="${reference}"${style} t="inlineStr"><is><t xml:space="preserve">${encodeXmlText(text)}</t></is></c>`
}

/**
 * 读 `.xlsx` 的第一张工作表。
 *
 * 四步：解 ZIP → 读 `sharedStrings.xml`（可能没有）→ 读 `xl/workbook.xml` 取
 * 第一张表的名字 → 读它对应的 sheet XML。
 */
export function readXlsx(source: Uint8Array): SheetContent {
  const entries = readZip(source)
  const sharedEntry = zipEntryOf(entries, 'xl/sharedStrings.xml')
  const shared = sharedEntry === undefined ? [] : sharedStringsOf(sharedEntry.data)

  const workbookEntry = zipEntryOf(entries, 'xl/workbook.xml')
  if (workbookEntry === undefined) {
    throw new Error('Excel 文件缺少 xl/workbook.xml')
  }
  // 第一张表在 `workbook.xml.rels` 里的顺序可能不是 sheet1 —— 按 rels 的 Id 反查，
  // 而不是硬编码 sheet1.xml。
  const relsEntry = zipEntryOf(entries, 'xl/_rels/workbook.xml.rels')
  const [workbookRoot] = parseXml(new TextDecoder('utf-8').decode(workbookEntry.data))
  const sheetsElement = workbookRoot === undefined ? undefined : childOf(workbookRoot, 'sheets')
  const firstSheet = sheetsElement === undefined ? undefined : childrenOf(sheetsElement, 'sheet')[0]
  const relationId = firstSheet?.attributes['r:id'] ?? firstSheet?.attributes['id'] ?? 'rId1'
  const target = targetOfRelation(relsEntry?.data, relationId) ?? 'worksheets/sheet1.xml'
  const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`
  const sheetEntry = zipEntryOf(entries, path) ?? zipEntryOf(entries, 'xl/worksheets/sheet1.xml')
  if (sheetEntry === undefined) {
    throw new Error('Excel 文件缺少工作表内容')
  }
  return sheetContentOf(sheetEntry.data, shared)
}

/**
 * 读 `.xlsx` 的**全部**工作表（含名字与隐藏位）。
 *
 * 与 {@link readXlsx} 同一套解析，只是不再「取第一张就收工」：`workbook.xml` 的
 * `<sheets>` 里每一项都有 `name` / `state` / `r:id`，逐个按 rels 反查 sheet XML。
 * 隐藏位是 `state="hidden"`（POI 的 `setSheetHidden(…, true)` 写这个；
 * `veryHidden` 是另一档，本实现不写也不认）。
 */
export function readXlsxSheets(source: Uint8Array): WorkbookSheet[] {
  const entries = readZip(source)
  const sharedEntry = zipEntryOf(entries, 'xl/sharedStrings.xml')
  const shared = sharedEntry === undefined ? [] : sharedStringsOf(sharedEntry.data)
  const workbookEntry = zipEntryOf(entries, 'xl/workbook.xml')
  if (workbookEntry === undefined) {
    throw new Error('Excel 文件缺少 xl/workbook.xml')
  }
  const relsEntry = zipEntryOf(entries, 'xl/_rels/workbook.xml.rels')
  const [workbookRoot] = parseXml(new TextDecoder('utf-8').decode(workbookEntry.data))
  const sheetsElement = workbookRoot === undefined ? undefined : childOf(workbookRoot, 'sheets')
  const sheetElements = sheetsElement === undefined ? [] : childrenOf(sheetsElement, 'sheet')
  if (sheetElements.length === 0) {
    throw new Error('Excel 文件没有工作表')
  }
  return sheetElements.map((element, index) => {
    const relationId = element.attributes['r:id'] ?? element.attributes['id'] ?? `rId${index + 1}`
    const target = targetOfRelation(relsEntry?.data, relationId) ?? `worksheets/sheet${index + 1}.xml`
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`
    const sheetEntry = zipEntryOf(entries, path) ?? zipEntryOf(entries, `xl/worksheets/sheet${index + 1}.xml`)
    if (sheetEntry === undefined) {
      throw new Error('Excel 文件缺少工作表内容')
    }
    return {
      name: element.attributes.name ?? `Sheet${index + 1}`,
      hidden: element.attributes.state === 'hidden' || element.attributes.state === 'veryHidden',
      content: sheetContentOf(sheetEntry.data, shared),
    }
  })
}

/** `sharedStrings.xml` → 文本数组。 */
function sharedStringsOf(source: Uint8Array): string[] {
  const [root] = parseXml(new TextDecoder('utf-8').decode(source))
  if (root === undefined) {
    return []
  }
  return childrenOf(root, 'si').map((item) => textOfRichRun(item).text)
}

/**
 * `<si>` / `<is>` 里取文本：`<t>` 直接在下面，或散在若干 `<r><t>` 里（富文本）。
 *
 * 同时返回第一段 `<rPr>` 是否存在 —— 富文本的**字体信息**不要，但两段拼起来的
 * 顺序要保，否则「加粗一半的单元格」会读成前半段。
 */
function textOfRichRun(element: XmlElement): { text: string } {
  const direct = childOf(element, 't')
  if (direct !== undefined) {
    return { text: direct.text }
  }
  let text = ''
  for (const run of childrenOf(element, 'r')) {
    const piece = childOf(run, 't')
    if (piece !== undefined) {
      text += piece.text
    }
  }
  return { text }
}

/** `workbook.xml.rels` 里 `Id == relationId` 的 Target。 */
function targetOfRelation(source: Uint8Array | undefined, relationId: string): string | undefined {
  if (source === undefined) {
    return undefined
  }
  const [root] = parseXml(new TextDecoder('utf-8').decode(source))
  if (root === undefined) {
    return undefined
  }
  for (const relation of childrenOf(root, 'Relationship')) {
    if (relation.attributes.Id === relationId) {
      return relation.attributes.Target
    }
  }
  return undefined
}

/** 一张 sheet XML → {@link SheetContent}。 */
function sheetContentOf(source: Uint8Array, shared: readonly string[]): SheetContent {
  const [root] = parseXml(new TextDecoder('utf-8').decode(source))
  if (root === undefined) {
    return { headers: new Map(), rows: [] }
  }
  const sheetData = findDescendant(root, 'sheetData')
  if (sheetData === undefined) {
    return { headers: new Map(), rows: [] }
  }
  const headers = new Map<number, string>()
  const rowsByIndex = new Map<number, Map<number, string>>()
  let fallbackRow = 0
  for (const rowElement of childrenOf(sheetData, 'row')) {
    // `r` 可能缺（某些工具不写），缺了按顺序累加。
    const declaredRow = Number(rowElement.attributes.r)
    const rowIndex = Number.isFinite(declaredRow) && declaredRow > 0 ? declaredRow - 1 : fallbackRow
    fallbackRow = rowIndex + 1
    let fallbackColumn = 0
    for (const cellElement of childrenOf(rowElement, 'c')) {
      const reference = cellElement.attributes.r
      const parsed = reference === undefined ? null : cellReferenceOf(reference)
      const columnIndex = parsed?.column ?? fallbackColumn
      fallbackColumn = columnIndex + 1
      const value = cellTextOf(cellElement, shared)
      /**
       * 只有「**没有这个 `<c>`**」才算缺格；`<c>` 在但文本是空串是**显式空串**，
       * 必须进 map（否则写出去的空串单元格读回来变成缺格，写读不对称）。
       *
       * 与 `biff.ts` 写入侧那条同源：`null` / `''` 在 POI 是两件事。
       * `cellTextOf` 对「`<c>` 里没有 `<v>` / `<is>`」也给 `''` —— 那是
       * 「单元格在、值是空」，同样按显式空串处理（与 `.xls` 读侧 `put()` 一致）。
       */
      if (rowIndex === 0) {
        headers.set(columnIndex, value)
        continue
      }
      const existing = rowsByIndex.get(rowIndex)
      if (existing === undefined) {
        rowsByIndex.set(rowIndex, new Map([[columnIndex, value]]))
      } else {
        existing.set(columnIndex, value)
      }
    }
  }
  const rows: SheetRow[] = [...rowsByIndex.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([rowIndex, values]) => ({ rowNumber: rowIndex + 1, values }))
  return { headers, rows }
}

/** 一个 `<c>` 的文本。 */
function cellTextOf(cell: XmlElement, shared: readonly string[]): string {
  const type = cell.attributes.t ?? 'n'
  if (type === 's') {
    const value = childOf(cell, 'v')?.text ?? ''
    const index = Number(value)
    return Number.isInteger(index) ? shared[index] ?? '' : ''
  }
  if (type === 'inlineStr') {
    const inline = childOf(cell, 'is')
    return inline === undefined ? '' : textOfRichRun(inline).text
  }
  if (type === 'str') {
    return childOf(cell, 'v')?.text ?? ''
  }
  if (type === 'b') {
    return (childOf(cell, 'v')?.text ?? '0') === '1' ? 'true' : 'false'
  }
  if (type === 'e') {
    // 错误单元格（`#N/A` 等）：按 Excel 显示的样子给。
    return childOf(cell, 'v')?.text ?? ''
  }
  const raw = childOf(cell, 'v')?.text ?? ''
  if (raw === '') {
    return ''
  }
  const value = Number(raw)
  if (!Number.isFinite(value)) {
    return raw
  }
  // 与 `.xls` 侧同一口径（`formatNumber`）：整数不带小数点、小数保留 15 位有效数字。
  if (Number.isInteger(value)) {
    return String(value)
  }
  return String(Number.parseFloat(value.toPrecision(15)))
}
