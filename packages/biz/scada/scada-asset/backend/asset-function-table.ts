/**
 * 函数点表的**读入**半边（Kotlin `ScadaFunctionTable.kt`，195 行）。
 *
 * | Kotlin | 行 | 这里 |
 * | --- | --- | --- |
 * | `parseFunctionTable()` / `functionRow()` | 45 | {@link parseFunctionTable} |
 * | `parseFunctionParameterTypes()` | 25 | 私有 `parseParameterTypes` |
 * | `planFunctionTable()` / `missingFunctionRows()` | 60 | {@link planFunctionTable} / 私有 `missingFunctionRows` |
 *
 * 写出的那一半（`exportFunctionTable()`）在 `asset-table.ts`。两份表共用
 * `eachTableRow()` 的切行切列与 `sameAsset()` 的比较，所以「导出的文本能再导入」
 * 这一条对两张表是同一句保证。
 *
 * ## 与变量表的四处差别
 *
 * | 维度 | 变量表 | 函数表 |
 * | --- | --- | --- |
 * | 列数 | 26 | 6 |
 * | 设备归属 | 要查 `iot_device` / `iot_node` | **不查**（函数不绑设备） |
 * | 重名判据 | 与「函数或大屏」重名 | 与「变量或大屏」重名 |
 * | 比较方式 | `effectiveContent()` 抹平默认块 | 直接 `sameAsset()` |
 *
 * 最后一行的原因：函数内容只有 `params` / `body` / `returns` / `paramTypes` 四个键，
 * 且 `paramTypes` 留空时不写入 —— 「写默认值」这件事在函数上没有对应物。
 */
import type { ScadaAssetView } from '../shared/index.ts'
import { references } from './asset-references.ts'
import {
  eachTableRow,
  emptyTableIssues,
  sameAsset,
  tableError,
  type ScadaTableIssue,
  type ScadaTableIssues,
  type ScadaTablePlan,
  type ScadaTableRow,
  type ScadaTableRowPlan,
} from './asset-table.ts'
import { validateHeader } from './asset-validation.ts'
import { validateFunctionContent } from './asset-variable.ts'

/** 函数点表的列数（`FUNCTION_TABLE_COLUMNS`）。 */
const FUNCTION_TABLE_COLUMNS = 6

/** 一个租户最多保存的变量与函数条数（两张表共用名额）。 */
const FUNCTION_CAPACITY = 1000

/** 参数类型只接受三基本类型（`FUNCTION_PARAMETER_TYPES`）。 */
const PARAMETER_TYPES = new Set(['number', 'string', 'boolean'])

/**
 * 解析函数点表（Kotlin `parseFunctionTable()`）。
 *
 * 与变量表同一个 `allowEmpty` 语义：只有「删除缺失项」时才允许空表。
 * 一份只有表头与注释的文本在默认路径上 400 `点表没有可识别的函数行`。
 */
export function parseFunctionTable(text: string, allowEmpty = false): ScadaTableIssues {
  const issues = emptyTableIssues()
  eachTableRow(text, issues, (line, cells) => {
    functionRow(line, cells, issues)
  })
  if (issues.rows.length === 0 && issues.list.length === 0 && !allowEmpty) {
    throw tableError('点表没有可识别的函数行')
  }
  return issues
}

/**
 * 生成函数点表计划（Kotlin `planFunctionTable()`）。
 *
 * 与变量表同形，只少一条「设备归属」判据：函数不绑定设备，所以「未装配的设备」
 * 这件事在函数表里不可能发生。其余三档（重复 → 重名 → 与库里比）次序一致。
 */
export function planFunctionTable(
  text: string,
  existing: readonly ScadaAssetView[],
  revision: string,
  deleteMissing = false,
): ScadaTablePlan {
  const parsed = parseFunctionTable(text, deleteMissing)
  const issues: ScadaTableIssue[] = [...parsed.list]
  const functions = new Map<string, ScadaAssetView>()
  for (const asset of existing) {
    if (asset.kind === 'FUNCTION') {
      functions.set(asset.code, asset)
    }
  }
  // 与单项保存一致：画面另有命名空间，变量、函数与大屏共用标识。
  const others = new Set(
    existing.filter((asset) => asset.kind !== 'FUNCTION' && asset.kind !== 'SCREEN').map((asset) => asset.code),
  )
  const seen = new Set<string>()
  const rows: ScadaTableRowPlan[] = []
  let creates = 0
  let updates = 0
  let unchanged = 0
  let invalid = 0
  for (const item of parsed.rows) {
    let action = 'INVALID'
    const duplicated = seen.has(item.code)
    seen.add(item.code)
    if (duplicated) {
      issues.push({ line: item.line, code: item.code, message: '标识在点表中重复' })
    } else if (others.has(item.code)) {
      issues.push({ line: item.line, code: item.code, message: '标识与当前租户的变量或大屏重名' })
    } else {
      const current = functions.get(item.code)
      if (current === undefined) {
        creates += 1
        action = 'CREATE'
      } else if (sameAsset(item.name, current, item)) {
        unchanged += 1
        action = 'UNCHANGED'
      } else {
        updates += 1
        action = 'UPDATE'
      }
    }
    if (action === 'INVALID') {
      invalid += 1
    }
    rows.push({ line: item.line, code: item.code, name: item.name, action })
  }
  const capacity = existing.filter((asset) => asset.kind === 'VARIABLE' || asset.kind === 'FUNCTION').length + creates
  if (capacity > FUNCTION_CAPACITY) {
    issues.push({ line: 0, code: null, message: `一个租户最多保存 ${FUNCTION_CAPACITY} 个变量与函数` })
  }
  const deleted = missingFunctionRows(parsed, existing, rows, issues, deleteMissing)
  return {
    revision,
    rows,
    issues,
    creates,
    updates,
    unchanged,
    deleted,
    invalid,
    canSave: issues.length === 0 && rows.length > 0,
  }
}

/**
 * 函数点表的删除语义（Kotlin `missingFunctionRows()`）：仍被表达式或函数体引用的
 * 函数不进删除计划，而是给出 `函数仍被引用，未列入删除：<名字们>`。
 *
 * 与变量表同一份判据（`references()`）：脚本 `source`、变量 `expression`、
 * 函数 `body` 里出现同名标识符（去掉字符串与注释之后）就算引用。
 */
function missingFunctionRows(
  parsed: ScadaTableIssues,
  existing: readonly ScadaAssetView[],
  rows: ScadaTableRowPlan[],
  issues: ScadaTableIssue[],
  deleteMissing: boolean,
): number {
  if (!deleteMissing) {
    return 0
  }
  const kept = new Set(parsed.rows.map((row) => row.code))
  const missing = existing.filter((asset) => asset.kind === 'FUNCTION' && !kept.has(asset.code))
  if (missing.length === 0) {
    return 0
  }
  const survivors = parsed.rows.map((row) => ({
    id: `draft:${row.code}`,
    code: row.code,
    name: row.name,
    kind: 'FUNCTION',
    revision: '0',
    content: row.content,
  }))
  const others = existing.filter((asset) => asset.kind !== 'FUNCTION')
  let deleted = 0
  for (const asset of [...missing].sort((left, right) => compareCode(left.code, right.code))) {
    const users = [...others, ...survivors].filter((user) => references(user, asset))
    if (users.length > 0) {
      issues.push({
        line: 0,
        code: asset.code,
        message: `函数仍被引用，未列入删除：${users.map((user) => user.name).join('、').slice(0, 120)}`,
      })
      continue
    }
    rows.push({ line: 0, code: asset.code, name: asset.name, action: 'DELETE' })
    deleted += 1
  }
  return deleted
}

/**
 * 一行函数的解析（Kotlin `functionRow()`）。
 *
 * 六列：标识、名称、参数、返回类型、函数体、参数类型。
 *
 * 两处默认值与一处拒绝：
 *
 * | 位置 | 规则 |
 * | --- | --- |
 * | 参数 | 逗号分隔、`trim()`、丢掉空段（所以 `"a, ,b"` 是两个参数） |
 * | 返回类型 | 留空按 `number` |
 * | 函数体 | 留空直接判「函数体不能为空」——多行函数体请在函数编辑器里维护 |
 */
function functionRow(line: number, cells: readonly string[], issues: ScadaTableIssues): void {
  if (cells.length > FUNCTION_TABLE_COLUMNS * 2) {
    issues.list.push({ line, code: null, message: `列数超出点表格式，最多 ${FUNCTION_TABLE_COLUMNS} 列` })
    return
  }
  const code = cellAt(cells, 0)
  const name = cellAt(cells, 1)
  if (code.length === 0) {
    issues.list.push({ line, code: null, message: '缺少函数标识' })
    return
  }
  if (name.length === 0) {
    issues.list.push({ line, code, message: '缺少函数名称' })
    return
  }
  const params = cellAt(cells, 2).split(',').map((param) => param.trim()).filter((param) => param.length > 0)
  const returnsCell = cellAt(cells, 3)
  const returns = returnsCell.length === 0 ? 'number' : returnsCell
  const body = cellAt(cells, 4)
  const typesCell = cellAt(cells, 5)
  if (body.length === 0) {
    issues.list.push({ line, code, message: '函数体不能为空' })
    return
  }
  const paramTypes = typesCell.length === 0 ? new Map<string, string>() : parseParameterTypes(typesCell, code, issues, line)
  if (paramTypes === null) {
    return
  }
  const content: Record<string, unknown> = { params, body, returns }
  // 只有显式写出类型契约时才落库，留空与省略等价，不产生无意义差异。
  if (paramTypes.size > 0) {
    content.paramTypes = Object.fromEntries(paramTypes)
  }
  try {
    validateHeader(code, name, 'FUNCTION')
    validateFunctionContent(content)
  } catch (error) {
    issues.list.push({
      line,
      code,
      message: error instanceof Error && error.message.length > 0 ? error.message : '函数定义不合法',
    })
    return
  }
  issues.rows.push({ line, code, name, content })
}

/**
 * 解析参数类型列：`x:number, tag:string`；键必须落在同名参数上，类型只接受三基本类型。
 *
 * 返回 `null` 表示该行已被判定为无效并记录了问题。重复键用 `Map` 的 `set` 返回值
 * 判（`declared.put(name, type) != null`）：Kotlin 那边是「覆盖成功说明原来有」，
 * 与「先 `has` 再 `set`」等价但少一次查找。
 */
function parseParameterTypes(
  text: string,
  code: string,
  issues: ScadaTableIssues,
  line: number,
): Map<string, string> | null {
  const declared = new Map<string, string>()
  for (const entry of text.split(',').map((part) => part.trim()).filter((part) => part.length > 0)) {
    const separator = entry.indexOf(':')
    const name = separator < 0 ? entry.trim() : entry.slice(0, separator).trim()
    const type = separator < 0 ? '' : entry.slice(separator + 1).trim().toLowerCase()
    if (name.length === 0 || type.length === 0) {
      issues.list.push({ line, code, message: '参数类型应写成 参数:类型' })
      return null
    }
    if (!PARAMETER_TYPES.has(type)) {
      issues.list.push({ line, code, message: '函数参数类型只支持 number、string 或 boolean' })
      return null
    }
    if (declared.has(name)) {
      issues.list.push({ line, code, message: `参数类型在点表中重复：${name}` })
      return null
    }
    declared.set(name, type)
  }
  return declared
}

/** 第 `index` 格（不存在的列按空串）。 */
function cellAt(cells: readonly string[], index: number): string {
  return cells[index]?.trim() ?? ''
}

/** 与 `asset-table.ts` 的 `compareCode` 同一份比较。 */
function compareCode(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}
