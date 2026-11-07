import assert from 'node:assert/strict'
import test from 'node:test'
import {
  enumLabel,
  evaluateExpression,
  expandRange,
  formatCell,
  mergeCells,
  mergeSpan,
  parseCellRef,
  parseExpression,
  renderCell,
  renderTable,
  unmergeCells
} from './report-table.mjs'

test('formatCell 支持整数/两位小数/百分比/日期/文本', () => {
  assert.equal(formatCell(3.7, 'integer'), '4')
  assert.equal(formatCell(3.14159, 'decimal2'), '3.14')
  assert.equal(formatCell(0.256, 'percent'), '25.6%')
  assert.equal(formatCell('2026-10-09T08:05:07', 'datetime'), '2026-10-09 08:05:07')
  assert.equal(formatCell(true, 'auto'), '是')
  assert.equal(formatCell(null, 'decimal2'), '')
  assert.equal(formatCell('abc', 'integer'), 'abc')
})

test('enumLabel 把编码映射为标签，未命中保留原值', () => {
  const dict = [
    { value: 1, label: '启用' },
    { value: 0, label: '停用' }
  ]
  assert.equal(enumLabel(1, dict), '启用')
  assert.equal(enumLabel('0', dict), '停用')
  assert.equal(enumLabel(9, dict), '9')
  assert.equal(enumLabel(null, dict), '')
})

test('mergeCells 归一化区间、拒绝重叠、支持拆分', () => {
  let merges = mergeCells([], { rowStart: 1, rowEnd: 0, colStart: 2, colEnd: 1 })
  assert.deepEqual(merges, [{ rowStart: 0, rowEnd: 1, colStart: 1, colEnd: 2 }])
  assert.throws(
    () => mergeCells(merges, { rowStart: 1, rowEnd: 2, colStart: 2, colEnd: 3 }),
    /重叠/
  )
  merges = mergeCells(merges, { rowStart: 5, rowEnd: 5, colStart: 5, colEnd: 5 })
  assert.equal(merges.length, 1, '单格合并不记录')
  const after = unmergeCells(merges, 1, 2)
  assert.deepEqual(after, [])
})

test('mergeSpan 锚点返回跨度、覆盖点隐藏', () => {
  const merges = [{ rowStart: 0, rowEnd: 1, colStart: 0, colEnd: 1 }]
  assert.deepEqual(mergeSpan(merges, 0, 0), { hidden: false, rowSpan: 2, colSpan: 2 })
  assert.deepEqual(mergeSpan(merges, 1, 1), { hidden: true })
  assert.deepEqual(mergeSpan(merges, 5, 5), { hidden: false, rowSpan: 1, colSpan: 1 })
})

test('parseCellRef 与 expandRange 解析 A1 引用与区间', () => {
  assert.deepEqual(parseCellRef('A1'), { row: 0, col: 0 })
  assert.deepEqual(parseCellRef('C3'), { row: 2, col: 2 })
  assert.deepEqual(parseCellRef('AA2'), { row: 1, col: 26 })
  assert.equal(parseCellRef('1A'), null)
  const cells = expandRange('A1:B2')
  assert.deepEqual(cells, [
    { row: 0, col: 0 },
    { row: 0, col: 1 },
    { row: 1, col: 0 },
    { row: 1, col: 1 }
  ])
  assert.deepEqual(expandRange('单格无效'), [])
})

test('parseExpression 仅接受内置函数', () => {
  assert.deepEqual(parseExpression('SUM(A1:A3)'), { name: 'SUM', args: ['A1:A3'] })
  assert.deepEqual(parseExpression(' count( a, b ) '), { name: 'COUNT', args: ['a', 'b'] })
  assert.equal(parseExpression('UNKNOWN(A1)'), null)
  assert.equal(parseExpression('SUM(A1'), null)
})

test('evaluateExpression 支持区间聚合、嵌套表达式与 IF', () => {
  const grid = [
    [{ value: 10 }, { value: 20 }],
    [{ value: 30 }, { expression: 'SUM(A1:B1)' }]
  ]
  assert.equal(evaluateExpression('SUM(A1:B1)', grid), 30)
  // B2 是表达式，递归求值为 30；故 (10+20+30+30)/4 = 22.5
  assert.equal(evaluateExpression('AVG(A1:B2)', grid), 22.5)
  assert.equal(evaluateExpression('MAX(A1:B2)', grid), 30)
  assert.equal(evaluateExpression('MIN(A1:B2)', grid), 10)
  // A1=10、B1=20、A2=30、B2 表达式求值=30，均为可解析数值
  assert.equal(evaluateExpression('COUNT(A1:B2)', grid), 4)
  assert.equal(evaluateExpression('IF(A1,B1,0)', grid), 20)
  assert.equal(evaluateExpression('NOPE(A1)', grid), '#ERR')
})

test('renderCell 支持变量、枚举与格式优先级', () => {
  const variables = { t: 25.678 }
  assert.equal(renderCell({ variable: 't', format: 'decimal2' }, { variables }), '25.68')
  assert.equal(renderCell({ value: 1, enumDictionary: [{ value: 1, label: '正常' }] }, {}), '正常')
  assert.equal(renderCell({ variable: 'missing' }, { variables }), '')
  // 上下文格式优先于单元格格式
  assert.equal(
    renderCell({ variable: 't', format: 'integer' }, { variables, format: 'decimal2' }),
    '25.68'
  )
})

test('renderTable 输出显示文本并处理合并占位与表达式列', () => {
  const grid = [
    [{ value: 1 }, { value: 2 }, { expression: 'SUM(A1:B1)' }],
    [{ value: 3 }, { value: 4 }, { expression: 'AVG(A2:B2)' }]
  ]
  const rows = renderTable(grid, { merges: [{ rowStart: 0, rowEnd: 0, colStart: 0, colEnd: 1 }] })
  assert.deepEqual(rows[0], ['1', '', '3'])
  assert.deepEqual(rows[1], ['3', '4', '3.5'])
})
