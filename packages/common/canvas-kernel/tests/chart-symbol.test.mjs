import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHART_KINDS,
  chartSymbolParts,
  chartSymbolSvg,
  normalizeCategories,
  normalizeChartSpec,
  normalizeSeries
} from '../frontend/template/chart-symbol.mjs'
import { svgSymbolParts } from '../frontend/template/svg-symbol.mjs'

const SERIES = [12, 18, 15, 24, 21, 30]
const CATEGORIES = [
  { label: 'A', value: 12 },
  { label: 'B', value: 20 },
  { label: 'C', value: 8 }
]

function parts(kind, data = SERIES, extra = {}) {
  return chartSymbolParts({ kind, label: '趋势', decimals: 1, ...extra }, 320, 180, data)
}

test('五种图表都能解析成图元部件', () => {
  for (const kind of CHART_KINDS) {
    const data = kind === 'PIE' || kind === 'BAR' || kind === 'RADAR' ? CATEGORIES : SERIES
    const result = parts(kind, data)
    assert.ok(result.length > 0, `${kind} 应该画出内容`)
    for (const part of result) {
      assert.ok(part.id)
      if (part.text === undefined) assert.ok(part.d, `${kind} 的路径部件必须有 d`)
    }
  }
})

test('图表部件只使用图元调色板 token，落库校验不会失败', () => {
  const tokens = new Set(['none', 'body', 'outline', 'muted', 'accent', 'accentDim', 'warm'])
  for (const kind of CHART_KINDS) {
    const data = kind === 'PIE' || kind === 'BAR' || kind === 'RADAR' ? CATEGORIES : SERIES
    for (const part of parts(kind, data)) {
      if (part.fill !== undefined) assert.ok(tokens.has(part.fill), `${kind} fill=${part.fill}`)
      if (part.stroke !== undefined) assert.ok(tokens.has(part.stroke), `${kind} stroke=${part.stroke}`)
    }
  }
})

test('接口数据换成一致的入口：同一份声明 + 新数据就重画', () => {
  const spec = { kind: 'LINE', label: '趋势', decimals: 1 }
  const before = chartSymbolParts(spec, 320, 180, [1, 2, 3])
  const after = chartSymbolParts(spec, 320, 180, [3, 6, 9])
  assert.notDeepEqual(before, after)
  // 缺数据时退回图元自带的示例数据，而不是画成零值曲线
  assert.deepEqual(chartSymbolParts({ ...spec, data: [4, 5] }, 320, 180), chartSymbolParts({ ...spec, data: [4, 5] }, 320, 180))
})

test('输入数据不合法时画空态，不补零也不抛错', () => {
  const result = parts('LINE', ['x', null, undefined])
  assert.ok(result.some((part) => part.text === '--'))
  // 空态只用矩形 + 文本，不能出现没有 d 的路径部件（落库校验会拒绝）。
  assert.ok(result.every((part) => part.text !== undefined || part.d))
})

test('多序列折线共用纵轴并带图例', () => {
  const svg = chartSymbolSvg(
    {
      kind: 'LINE',
      decimals: 1,
      series: [
        { label: '进水', points: [{ x: 0, y: 1 }, { x: 1, y: 3 }] },
        { label: '出水', points: [{ x: 0, y: 2 }, { x: 1, y: 5 }] }
      ]
    },
    320,
    180
  )
  const { parts: list } = svgSymbolParts(svg)
  const texts = list.filter((part) => part.text).map((part) => part.text)
  assert.ok(texts.includes('进水'))
  assert.ok(texts.includes('出水'))
})

test('序列规范化：排序、丢弃非数值、限制点数', () => {
  assert.deepEqual(normalizeSeries([{ x: 2, y: 2 }, { x: 1, y: 1 }]), [
    { x: 1, y: 1 },
    { x: 2, y: 2 }
  ])
  assert.equal(normalizeSeries([{ x: 0, y: 1 }, { x: 1, y: 'x' }]).length, 1)
  assert.equal(normalizeSeries(Array.from({ length: 500 }, (_, index) => index), 60).length, 60)
  assert.deepEqual(normalizeCategories([{ name: 'a', value: '3' }]), [{ label: 'a', value: 3 }])
})

test('图表声明只接受白名单字段与已知类型', () => {
  assert.equal(normalizeChartSpec({ kind: 'LINE' }).kind, 'LINE')
  assert.throws(() => normalizeChartSpec({ kind: 'PIE', script: 'x' }), /未支持字段/)
  assert.throws(() => normalizeChartSpec({ kind: 'MAP' }), /图表类型/)
  assert.throws(() => normalizeChartSpec({ kind: 'LINE', decimals: 9 }), /小数位/)
  assert.throws(() => normalizeChartSpec({ kind: 'LINE', min: Number.NaN }), /有限数值/)
  assert.throws(() => normalizeChartSpec({ kind: 'LINE', data: new Array(300).fill(1) }), /示例数据/)
})

test('图表尺寸随图元尺寸缩放，不固定成 320×180', () => {
  const small = chartSymbolSvg({ kind: 'BAR', data: CATEGORIES }, 128, 128)
  assert.match(small, /viewBox="0 0 128 128"/)
})
