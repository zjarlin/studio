// 报表表格（白皮书 §5.7.1）：行列标与格式、单元格合并拆分、枚举表输出、
// 变量/表达式输出、内置报表函数。纯逻辑，不接触 DOM。

/** 单元格格式规范：白皮书「单元格格式规范」。 */
export const CELL_FORMATS = [
  { value: 'auto', label: '自动' },
  { value: 'integer', label: '整数' },
  { value: 'decimal2', label: '两位小数' },
  { value: 'percent', label: '百分比' },
  { value: 'datetime', label: '日期时间' },
  { value: 'text', label: '文本' }
]

function pad(value) {
  return String(value).padStart(2, '0')
}

/** 按格式规范渲染单个值；无法转换时退回原始文本。 */
export function formatCell(value, format = 'auto') {
  if (value === null || value === undefined) return ''
  switch (format) {
    case 'integer': {
      const n = Number(value)
      return Number.isFinite(n) ? String(Math.round(n)) : String(value)
    }
    case 'decimal2': {
      const n = Number(value)
      return Number.isFinite(n) ? n.toFixed(2) : String(value)
    }
    case 'percent': {
      const n = Number(value)
      return Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : String(value)
    }
    case 'datetime': {
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      return (
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
        `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
      )
    }
    case 'text':
      return String(value)
    case 'auto':
    default:
      if (typeof value === 'boolean') return value ? '是' : '否'
      if (typeof value === 'object') return JSON.stringify(value)
      return String(value)
  }
}

/** 枚举表输出：把编码映射为标签；未命中保留原值。 */
export function enumLabel(value, dictionary) {
  if (value === null || value === undefined) return ''
  const key = String(value)
  const found = (dictionary ?? []).find((item) => String(item.value) === key)
  return found ? found.label : key
}

/** 合并区域：把一组单元格合并为一个矩形块（白皮书「单元格合并拆分」）。
 * 返回规范化区间，并拒绝重叠合并。 */
export function normalizeMerge(merge) {
  const rowStart = Math.min(Number(merge.rowStart), Number(merge.rowEnd))
  const rowEnd = Math.max(Number(merge.rowStart), Number(merge.rowEnd))
  const colStart = Math.min(Number(merge.colStart), Number(merge.colEnd))
  const colEnd = Math.max(Number(merge.colStart), Number(merge.colEnd))
  if (![rowStart, rowEnd, colStart, colEnd].every((n) => Number.isInteger(n) && n >= 0)) {
    throw new Error('合并区域不合法')
  }
  return { rowStart, rowEnd, colStart, colEnd }
}

function overlap(left, right) {
  return !(
    left.rowEnd < right.rowStart ||
    right.rowEnd < left.rowStart ||
    left.colEnd < right.colStart ||
    right.colEnd < left.colStart
  )
}

/** 应用合并：返回合并后的区间列表；重叠时拒绝。 */
export function mergeCells(merges, candidate) {
  const next = normalizeMerge(candidate)
  if (next.rowStart === next.rowEnd && next.colStart === next.colEnd) return [...(merges ?? [])]
  for (const existing of merges ?? []) {
    if (overlap(existing, next)) throw new Error('合并区域与已有合并重叠')
  }
  return [...(merges ?? []), next]
}

/** 拆分：移除完全覆盖给定单元格的合并区间。 */
export function unmergeCells(merges, row, col) {
  return (merges ?? []).filter(
    (merge) =>
      !(
        row >= merge.rowStart &&
        row <= merge.rowEnd &&
        col >= merge.colStart &&
        col <= merge.colEnd
      )
  )
}

/** 合并表格中的占位：被合并覆盖的非锚点单元格应跳过渲染。 */
export function mergeSpan(merges, row, col) {
  for (const merge of merges ?? []) {
    const anchor = row === merge.rowStart && col === merge.colStart
    const covered =
      row >= merge.rowStart && row <= merge.rowEnd && col >= merge.colStart && col <= merge.colEnd
    if (!covered) continue
    if (!anchor) return { hidden: true }
    return {
      hidden: false,
      rowSpan: merge.rowEnd - merge.rowStart + 1,
      colSpan: merge.colEnd - merge.colStart + 1
    }
  }
  return { hidden: false, rowSpan: 1, colSpan: 1 }
}

/** 内置报表函数：白皮书「报表提供了大量的函数」。 */
export const REPORT_FUNCTIONS = {
  SUM: (values) => sum(values),
  AVG: (values) => {
    const nums = numbers(values)
    return nums.length ? sum(nums) / nums.length : null
  },
  MAX: (values) => extremum(values, Math.max),
  MIN: (values) => extremum(values, Math.min),
  COUNT: (values) => numbers(values).length,
  IF: (args) => (args?.[0] ? args[1] : args[2]),
  CONCAT: (values) =>
    (values ?? []).map((v) => (v === null || v === undefined ? '' : String(v))).join('')
}

function numbers(values) {
  return (values ?? []).map(Number).filter((n) => Number.isFinite(n))
}

function sum(values) {
  const nums = numbers(values)
  return nums.length ? nums.reduce((acc, n) => acc + n, 0) : null
}

function extremum(values, pick) {
  const nums = numbers(values)
  return nums.length ? nums.reduce((acc, n) => pick(acc, n)) : null
}

/** 解析形如 SUM(A1:A3) 的表达式为函数名与参数片段。 */
export function parseExpression(text) {
  const matched = /^\s*([A-Za-z]+)\s*\((.*)\)\s*$/.exec(String(text ?? ''))
  if (!matched) return null
  const name = matched[1].toUpperCase()
  if (!REPORT_FUNCTIONS[name]) return null
  return { name, args: splitArgs(matched[2]) }
}

function splitArgs(text) {
  const args = []
  let depth = 0
  let current = ''
  for (const char of String(text ?? '')) {
    if (char === ',' && depth === 0) {
      args.push(current.trim())
      current = ''
      continue
    }
    if (char === '(') depth += 1
    if (char === ')') depth -= 1
    current += char
  }
  if (current.trim() !== '') args.push(current.trim())
  return args
}

/** 解析 A1 形式单元格引用为 0 基行列。 */
export function parseCellRef(ref) {
  const matched = /^([A-Za-z]+)(\d+)$/.exec(String(ref ?? '').trim())
  if (!matched) return null
  const letters = matched[1].toUpperCase()
  let col = 0
  for (const char of letters) col = col * 26 + (char.charCodeAt(0) - 64)
  return { row: Number(matched[2]) - 1, col: col - 1 }
}

/** 展开 A1:A3 或单个引用为单元格坐标列表。 */
export function expandRange(range) {
  const text = String(range ?? '').trim()
  const matched = /^([A-Za-z]+\d+):([A-Za-z]+\d+)$/.exec(text)
  if (!matched) {
    const single = parseCellRef(text)
    return single ? [single] : []
  }
  const start = parseCellRef(matched[1])
  const end = parseCellRef(matched[2])
  if (!start || !end) return []
  const cells = []
  for (let row = Math.min(start.row, end.row); row <= Math.max(start.row, end.row); row += 1) {
    for (let col = Math.min(start.col, end.col); col <= Math.max(start.col, end.col); col += 1) {
      cells.push({ row, col })
    }
  }
  return cells
}

/** 取单元格原始值：优先字面量，其次变量绑定。 */
export function resolveCellValue(cell, variables) {
  if (!cell) return null
  if (cell.expression) return null // 表达式另经 evaluateExpression 处理
  if (cell.variable) {
    const value = (variables ?? {})[cell.variable]
    return value === undefined ? null : value
  }
  return cell.value ?? null
}

/**
 * 计算单元格显示文本：支持枚举表输出、格式规范与变量输出。
 * 表达式单元格交给 evaluateExpression（需要整表取值）。
 */
export function renderCell(cell, context = {}) {
  if (!cell) return ''
  const { variables = {}, dictionary = [], format } = context
  const raw = resolveCellValue(cell, variables)
  if (cell.enumDictionary) return enumLabel(raw, cell.enumDictionary)
  const effectiveFormat = format ?? cell.format ?? 'auto'
  return formatCell(raw, effectiveFormat)
}

/**
 * 求解表达式单元格：支持区间引用与内置函数，递归求值依赖单元格。
 * 返回数值/文本；无法解析或循环引用时返回错误标记。
 */
export function evaluateExpression(text, grid, options = {}) {
  const parsed = parseExpression(text)
  if (!parsed) return '#ERR'
  const values = []
  for (const arg of parsed.args) {
    if (parsed.name === 'IF') {
      values.push(resolveArg(arg, grid, options))
      continue
    }
    const cells = expandRange(arg)
    if (cells.length) {
      for (const { row, col } of cells) values.push(resolveArgValue(grid, row, col, options))
    } else {
      const literal = Number(arg)
      values.push(Number.isFinite(literal) ? literal : resolveArg(arg, grid, options))
    }
  }
  const result = REPORT_FUNCTIONS[parsed.name](values)
  return result === null || result === undefined ? '' : result
}

function resolveArg(arg, grid, options) {
  const cell = parseCellRef(arg)
  if (cell) return resolveArgValue(grid, cell.row, cell.col, options)
  const literal = Number(arg)
  if (Number.isFinite(literal)) return literal
  return arg.replace(/^"|"$/g, '')
}

function resolveArgValue(grid, row, col, options) {
  const cell = (grid ?? [])[row]?.[col]
  if (!cell) return null
  if (cell.expression) {
    const nested = evaluateExpression(cell.expression, grid, options)
    return nested === '#ERR' ? null : Number(nested)
  }
  const raw = resolveCellValue(cell, options.variables)
  const n = Number(raw)
  return Number.isFinite(n) ? n : raw
}

/** 计算整表：返回二维显示文本，并处理合并占位。 */
export function renderTable(grid, options = {}) {
  const merges = options.merges ?? []
  const rows = (grid ?? []).map((line, rowIndex) =>
    (line ?? []).map((cell, colIndex) => {
      const span = mergeSpan(merges, rowIndex, colIndex)
      if (span.hidden) return ''
      if (cell?.expression) return String(evaluateExpression(cell.expression, grid, options))
      return renderCell(cell, options)
    })
  )
  return rows
}
