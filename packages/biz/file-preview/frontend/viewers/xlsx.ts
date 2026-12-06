/**
 * 表格：SheetJS 出数据，`spreadsheet-layout.ts` 出样式，两条流在这里合成一张
 * 能滚动的 HTML 表。
 *
 * 旧插件 `xlsx.js` 的两条硬边界原样保留：
 * - 首屏只画前 2000 行 × 200 列。10 万行的表全量建 DOM 会把页面钉死，而「看一眼」
 *   只需要开头；超出时在标题里写明「已截断」，不假装完整。
 * - 打印区域默认生效（`_xlnm.Print_Area`），并给一个「查看完整工作表」的切换 ——
 *   Excel 里看到的是一页纸，直接铺开全部单元格会让人以为图纸被裁了。
 *
 * 样式来源是**原始 OOXML**而不是 SheetJS：社区版把 `fontId`/`fillId` 丢掉了一部分，
 * 只靠它渲染出来的表是黑白网格。解析失败时 `layout` 为 `null`，退化成黑白但内容完整。
 */
import * as XLSX from 'xlsx'
import type { Viewer } from './contract.ts'
import { spreadsheetLayout, type SpreadsheetLayout } from './spreadsheet-layout.ts'

const MAX_ROWS = 2000
const MAX_COLUMNS = 200

/** 取某个样式索引对应的 CSS；越界或没有样式表时返回 `undefined`。 */
function cssOf(layout: SpreadsheetLayout | null, id: number | undefined): Readonly<Record<string, string>> | undefined {
  if (layout === null || id === undefined) return undefined
  return layout.css[id]
}

/** 把「A1:H40」这类打印区域换成 SheetJS 的 range；格式不合法返回 `null`。 */
function decodePrintArea(area: string | undefined): XLSX.Range | null {
  if (area === undefined || !/^[A-Z]+[0-9]+:[A-Z]+[0-9]+$/.test(area)) return null
  return XLSX.utils.decode_range(area)
}

const viewer: Viewer = async (container, file, helpers) => {
  const workbook = XLSX.read(file.bytes, { type: 'array', cellDates: true, cellStyles: true })
  let layout: SpreadsheetLayout | null = null
  try {
    layout = await spreadsheetLayout(file.bytes)
  } catch (error) {
    // 样式是增强项：读不出来不该让整张表打不开。
    console.warn('[file-preview] 表格样式解析失败，退回黑白表格', error)
  }
  if (!container.isConnected) return undefined

  const shell = document.createElement('div')
  shell.style.cssText = 'display:flex;flex-direction:column;min-height:100%'

  const controls = document.createElement('div')
  controls.className = 'preview-toolbar'
  controls.style.cssText =
    'position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid #d7dee5;background:#fff'
  const buttonStyle =
    'padding:4px 10px;border:1px solid #d1d5db;border-radius:6px;background:#fff;cursor:pointer;font-size:12px'
  const fit = document.createElement('button')
  fit.type = 'button'
  fit.textContent = '适应宽度'
  fit.style.cssText = buttonStyle
  const actual = document.createElement('button')
  actual.type = 'button'
  actual.textContent = '原始大小'
  actual.style.cssText = buttonStyle
  const area = document.createElement('button')
  area.type = 'button'
  area.textContent = '查看完整工作表'
  area.style.cssText = buttonStyle
  const tabsHost = document.createElement('div')
  tabsHost.style.cssText =
    'display:flex;gap:6px;overflow-x:auto;padding:8px 12px;border-bottom:1px solid #d7dee5;background:#fff'
  const body = document.createElement('div')
  body.style.cssText = 'flex:1;overflow:auto;background:#fff'
  controls.append(fit, actual, area)
  shell.append(tabsHost, body)
  shell.insertBefore(controls, body)
  container.replaceChildren(shell)

  if (workbook.SheetNames.length === 0) {
    helpers.fail('工作簿里没有工作表')
    return undefined
  }

  let usePrintArea = true
  let fitWidth = true
  let active: string | null = null
  let resize: () => void = () => {}
  const resizeObserver = new ResizeObserver(() => resize())
  resizeObserver.observe(body)

  const buttons = new Map<string, HTMLButtonElement>()

  fit.addEventListener('click', () => { fitWidth = true; resize() })
  actual.addEventListener('click', () => { fitWidth = false; resize() })
  area.addEventListener('click', () => {
    if (active === null) return
    usePrintArea = !usePrintArea
    show(active)
  })

  const show = (name: string): void => {
    if (active === name) return
    active = name
    for (const [key, button] of buttons) {
      const on = key === name
      button.style.fontWeight = on ? '700' : '400'
      button.style.borderColor = on ? '#0f766e' : '#d7dee5'
      button.style.color = on ? '#0f766e' : 'inherit'
    }
    const sheet = workbook.Sheets[name]
    if (sheet === undefined) {
      helpers.fail(`找不到工作表「${name}」`)
      return
    }
    const info = layout?.sheets.get(name)
    const printRange = decodePrintArea(info?.printArea)
    const range = usePrintArea && printRange !== null
      ? printRange
      : XLSX.utils.decode_range(sheet['!ref'] ?? 'A1')
    area.hidden = printRange === null
    area.textContent = usePrintArea ? '查看完整工作表' : '仅显示打印区域'

    const table = document.createElement('table')
    table.className = 'preview-spreadsheet'
    table.style.cssText = 'border-collapse:collapse;table-layout:fixed;color:#000;background:#fff'
    const lastRow = Math.min(range.e.r, MAX_ROWS - 1)
    const lastColumn = Math.min(range.e.c, MAX_COLUMNS - 1)

    const widths: number[] = []
    const colgroup = document.createElement('colgroup')
    for (let column = 0; column <= lastColumn; column += 1) {
      const definition = info?.columns[column]
      const width = definition?.hidden
        ? 0
        : (definition?.width ?? sheet['!cols']?.[column]?.wpx ?? 64)
      widths.push(width)
      const col = document.createElement('col')
      col.style.width = `${width}px`
      colgroup.append(col)
    }
    table.style.width = `${widths.reduce((sum, width) => sum + width, 0)}px`
    table.append(colgroup)

    const merges = sheet['!merges'] ?? []
    for (let row = 0; row <= lastRow; row += 1) {
      const definition = info?.rows.get(row)
      if (definition?.hidden === true) continue
      const tr = document.createElement('tr')
      tr.style.height = `${definition?.height || info?.defaultHeight || sheet['!rows']?.[row]?.hpt || 15}pt`
      for (let column = 0; column <= lastColumn; column += 1) {
        if (info?.columns[column]?.hidden === true) continue
        const merge = merges.find(
          (item) => row >= item.s.r && row <= item.e.r && column >= item.s.c && column <= item.e.c,
        )
        // 合并区域只有左上角出 `<td>`，其余跳过（`rowSpan`/`colSpan` 在左上角声明）。
        if (merge !== undefined && (row !== merge.s.r || column !== merge.s.c)) continue
        const address = XLSX.utils.encode_cell({ r: row, c: column })
        const cell = sheet[address] as XLSX.CellObject | undefined
        const td = document.createElement('td')
        td.dataset.cell = address
        td.textContent = cell !== undefined ? XLSX.utils.format_cell(cell) : ''
        td.style.cssText = 'padding:0 2px;overflow:hidden;white-space:pre;font-size:11pt;vertical-align:bottom'
        if (info?.gridlines ?? true) td.style.border = '1px solid #e2e8ee'
        const styleId = info?.cells.get(address) ?? definition?.style ?? info?.columns[column]?.style ?? 0
        Object.assign(td.style, cssOf(layout, styleId) ?? {})
        if (td.style.textAlign === '') td.style.textAlign = cell?.t === 'n' ? 'right' : 'left'
        if (merge !== undefined) {
          td.rowSpan = Math.min(merge.e.r, lastRow) - row + 1
          td.colSpan = Math.min(merge.e.c, lastColumn) - column + 1
          // 合并区域右侧 / 底部的边框存在尾单元格上，左上角要显式抄过来，否则缺一条线。
          const rightId = info?.cells.get(XLSX.utils.encode_cell({ r: row, c: merge.e.c }))
          const bottomId = info?.cells.get(XLSX.utils.encode_cell({ r: merge.e.r, c: column }))
          const right = cssOf(layout, rightId)?.['borderRight']
          const bottom = cssOf(layout, bottomId)?.['borderBottom']
          if (right !== undefined && right !== 'none') td.style.borderRight = right
          if (bottom !== undefined && bottom !== 'none') td.style.borderBottom = bottom
        }
        tr.append(td)
      }
      table.append(tr)
    }

    const notice = range.e.r >= MAX_ROWS || range.e.c >= MAX_COLUMNS ? '（超出预览范围的单元格已截断）' : ''
    const caption = document.createElement('p')
    caption.textContent = `工作表「${name}」· ${range.e.r + 1} 行 ${notice}`
    caption.style.cssText = 'margin:12px;font-size:12px;opacity:.7'
    const paper = document.createElement('div')
    paper.style.cssText = 'position:relative;margin:0 12px 12px'
    table.style.transformOrigin = 'top left'
    paper.append(table)
    body.replaceChildren(caption, paper)

    resize = () => {
      const width = widths.reduce((sum, value) => sum + value, 0)
      const available = body.clientWidth - 24
      const scale = fitWidth ? Math.min(1, Math.max(0.1, available > 0 ? available / width : 1)) : 1
      table.style.transform = `scale(${scale})`
      paper.style.width = `${width * scale}px`
      paper.style.height = `${table.offsetHeight * scale}px`
      table.style.position = 'absolute'
    }
    requestAnimationFrame(resize)
  }

  for (const name of workbook.SheetNames) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = name
    button.style.cssText = `${buttonStyle};white-space:nowrap`
    button.addEventListener('click', () => show(name))
    buttons.set(name, button)
    tabsHost.append(button)
  }

  const first = workbook.SheetNames[0]
  if (first !== undefined) show(first)
  helpers.report(`${workbook.SheetNames.length} 个工作表 · ${workbook.SheetNames.join(' / ')}`)
  return () => resizeObserver.disconnect()
}

export default viewer
