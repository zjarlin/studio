/**
 * 从原始 OOXML 读回 SheetJS 社区版没有保留的东西：字体、填充、边框、对齐、
 * 行高 / 列宽 / 隐藏、打印区域、网格线开关。
 *
 * 旧插件 `spreadsheet-layout.js`（85 行）的逐条移植。为什么不给 SheetJS Pro 付费：
 * 社区版 `cellStyles` 选项只能带回一份残缺的 `s` 结构，而这张表要的是
 * 「打开后长得和 Excel 一样」，样式是主要判据。
 *
 * ## 边界
 * - 只处理 `.xlsx`/`.xlsm`/`.ods` 里的 ZIP 形态（首两字节 `PK`）；老 `.xls`（BIFF）
 *   没有 OOXML，直接返回 `null` —— 调用方退化成 SheetJS 的默认样式。
 * - 解析失败不抛：样式是增强项，缺了仍有内容可看。所以每个可能为空的节点都用
 *   `?.`，并且对外只返回「解析成功的部分」。
 * - 工作表按 `workbook.xml` 里的 `r:id` 找 target，不按文件名排序猜。
 */
import JSZip from 'jszip'

export interface SheetLayout {
  /** `_xlnm.Print_Area` 定义，形如 `A1:H40`（已去 `$`）。 */
  readonly printArea: string | undefined
  /** 单元格坐标（`B7`）→ `cellXfs` 索引。 */
  readonly cells: ReadonlyMap<string, number>
  readonly rows: ReadonlyMap<number, SheetRowLayout>
  readonly columns: readonly (SheetColumnLayout | undefined)[]
  readonly defaultHeight: number
  readonly gridlines: boolean
}

export interface SheetRowLayout {
  readonly height: number
  readonly hidden: boolean
  readonly style: number
}

export interface SheetColumnLayout {
  readonly width: number
  readonly hidden: boolean
  readonly style: number
}

/** `cellXfs` 索引 → 可直接 `Object.assign` 到 `HTMLElement.style` 的键值。 */
export type CellCss = Readonly<Record<string, string>>

export interface SpreadsheetLayout {
  readonly css: readonly CellCss[]
  readonly sheets: ReadonlyMap<string, SheetLayout>
}

const children = (node: Element | null | undefined, name: string): Element[] =>
  [...(node?.children ?? [])].filter((child) => child.localName === name)
const child = (node: Element | null | undefined, name: string): Element | undefined =>
  children(node, name)[0]
const attr = (node: Element | null | undefined, name: string, fallback = ''): string =>
  node?.getAttribute(name) ?? fallback
const xml = (text: string): Document => new DOMParser().parseFromString(text, 'application/xml')

const RELATIONSHIP_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** 首两字节不是 `PK` 就不是 ZIP，也就没有 OOXML 样式。 */
function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b
}

/**
 * 读一份工作簿的样式布局。
 *
 * 返回 `null` 表示「不是 ZIP / 没有 workbook.xml」——调用方据此跳过样式，
 * 而不是把整张表判成失败。
 */
export async function spreadsheetLayout(bytes: Uint8Array): Promise<SpreadsheetLayout | null> {
  if (!isZip(bytes)) return null
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch {
    return null
  }
  if (zip.file('xl/workbook.xml') === null) return null

  const read = async (path: string): Promise<Document | null> => {
    const entry = zip.file(path)
    if (entry === null) return null
    try {
      return xml(await entry.async('string'))
    } catch {
      return null
    }
  }

  // ── 颜色：rgb 优先，其次按 theme 索引取主题色板，最后叠 tint ───────────────
  const styles = (await read('xl/styles.xml'))?.documentElement ?? null
  const theme = await read('xl/theme/theme1.xml')
  const scheme = theme?.getElementsByTagNameNS('*', 'clrScheme')[0]
  const palette: (string | undefined)[] = [...(scheme?.children ?? [])].map(
    (node) => attr(node.firstElementChild, 'lastClr', attr(node.firstElementChild, 'val')),
  )
  // Excel 的主题索引顺序与 theme XML 的书写顺序不同：前四个是 lt1/dk1/lt2/dk2 ↔ dk1/lt1/dk2/lt2。
  const head = [palette[1], palette[0], palette[3], palette[2]]
  for (let index = 0; index < head.length; index += 1) {
    const value = head[index]
    if (value !== undefined) palette[index] = value
  }
  const color = (node: Element | null | undefined): string => {
    const rgb = attr(node, 'rgb') || palette[Number(attr(node, 'theme', '-1'))]
    if (rgb === undefined || !/^[a-f\d]{6,8}$/i.test(rgb)) return '#000000'
    const channels = (rgb.slice(-6).match(/../g) ?? []).map((value) => parseInt(value, 16))
    const tint = Number(attr(node, 'tint', '0'))
    const mixed = channels.map((value) =>
      Math.round(tint < 0 ? value * (1 + tint) : value + (255 - value) * tint),
    )
    return `rgb(${mixed.join(',')})`
  }

  const fonts = children(child(styles, 'fonts'), 'font')
  const fills = children(child(styles, 'fills'), 'fill')
  const borders = children(child(styles, 'borders'), 'border')
  const formats = children(child(styles, 'cellXfs'), 'xf')

  const borderOf = (node: Element | null | undefined): string => {
    const style = attr(node, 'style')
    if (style === '') return 'none'
    const width = style === 'thick' ? 3 : style.startsWith('medium') || style === 'double' ? 2 : 1
    const line =
      style === 'double'
        ? 'double'
        : style.includes('Dash') || style === 'dashed'
          ? 'dashed'
          : style === 'dotted'
            ? 'dotted'
            : 'solid'
    return `${width}px ${line} ${color(child(node, 'color'))}`
  }

  const ALIGN: Record<string, string> = {
    center: 'center',
    centerContinuous: 'center',
    right: 'right',
    left: 'left',
    justify: 'justify',
    distributed: 'justify',
  }

  const css: CellCss[] = formats.map((format) => {
    const font = fonts[Number(attr(format, 'fontId', '0'))]
    const fill = child(fills[Number(attr(format, 'fillId', '0'))], 'patternFill')
    const edges = borders[Number(attr(format, 'borderId', '0'))]
    const alignment = child(format, 'alignment')
    const horizontal = attr(alignment, 'horizontal')
    const vertical = attr(alignment, 'vertical', 'bottom')
    return {
      fontFamily: `${attr(child(font, 'name'), 'val', 'Arial')}, "Noto Serif CJK SC", serif`,
      fontSize: `${Number(attr(child(font, 'sz'), 'val', '11'))}pt`,
      fontWeight: child(font, 'b') !== undefined && attr(child(font, 'b'), 'val') !== '0' ? '700' : '400',
      fontStyle: child(font, 'i') !== undefined ? 'italic' : 'normal',
      textDecoration: child(font, 'u') !== undefined
        ? 'underline'
        : child(font, 'strike') !== undefined
          ? 'line-through'
          : 'none',
      color: color(child(font, 'color')),
      backgroundColor: attr(fill, 'patternType') === 'solid' ? color(child(fill, 'fgColor')) : '#ffffff',
      textAlign: ALIGN[horizontal] ?? '',
      verticalAlign: vertical === 'center' ? 'middle' : vertical,
      whiteSpace: attr(alignment, 'wrapText') === '1' ? 'pre-wrap' : 'pre',
      borderTop: borderOf(child(edges, 'top')),
      borderBottom: borderOf(child(edges, 'bottom')),
      borderLeft: borderOf(child(edges, 'left')),
      borderRight: borderOf(child(edges, 'right')),
    }
  })

  // ── 工作表：名称 → 布局 ────────────────────────────────────────────────
  const workbook = await read('xl/workbook.xml')
  if (workbook === null) return { css, sheets: new Map() }
  const relations = await read('xl/_rels/workbook.xml.rels')
  const targets = new Map(
    [...(relations?.documentElement.children ?? [])].map((node) => [attr(node, 'Id'), attr(node, 'Target')]),
  )
  const printAreas = new Map(
    [...workbook.getElementsByTagNameNS('*', 'definedName')]
      .filter((node) => attr(node, 'name') === '_xlnm.Print_Area')
      .map((node) => [
        Number(attr(node, 'localSheetId')),
        (node.textContent ?? '').split('!').pop()?.replaceAll('$', '') ?? '',
      ]),
  )

  const sheets = new Map<string, SheetLayout>()
  let sheetIndex = 0
  for (const sheet of workbook.getElementsByTagNameNS('*', 'sheet')) {
    const target = targets.get(sheet.getAttributeNS(RELATIONSHIP_NS, 'id') ?? '')
    const index = sheetIndex
    sheetIndex += 1
    if (target === undefined) continue
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`
    const root = (await read(path))?.documentElement
    if (root === undefined) continue

    const cells = new Map<string, number>(
      [...root.getElementsByTagNameNS('*', 'c')].map((node) => [attr(node, 'r'), Number(attr(node, 's', '0'))]),
    )
    const rows = new Map<number, SheetRowLayout>(
      [...root.getElementsByTagNameNS('*', 'row')].map((node) => [
        Number(attr(node, 'r')) - 1,
        { height: Number(attr(node, 'ht', '0')), hidden: attr(node, 'hidden') === '1', style: Number(attr(node, 's', '0')) },
      ]),
    )
    const columns: (SheetColumnLayout | undefined)[] = []
    for (const node of root.getElementsByTagNameNS('*', 'col')) {
      const max = Math.min(Number(attr(node, 'max')), 200)
      for (let column = Number(attr(node, 'min')) - 1; column < max; column += 1) {
        columns[column] = {
          // OOXML 的字符宽度 → 像素：近似 7px/字符 + 5px 内边距（旧插件同一系数）。
          width: Number(attr(node, 'width', '8.43')) * 7 + 5,
          hidden: attr(node, 'hidden') === '1',
          style: Number(attr(node, 'style', '0')),
        }
      }
    }
    const defaults = child(root, 'sheetFormatPr')
    const sheetViews = child(root, 'sheetViews')
    const sheetView = child(sheetViews, 'sheetView')
    sheets.set(attr(sheet, 'name'), {
      printArea: printAreas.get(index),
      cells,
      rows,
      columns,
      defaultHeight: Number(attr(defaults, 'defaultRowHeight', '15')),
      gridlines: attr(sheetView, 'showGridLines') !== '0',
    })
  }

  return { css, sheets }
}
