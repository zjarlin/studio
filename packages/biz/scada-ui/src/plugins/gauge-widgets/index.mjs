import {
  arcPath,
  boolean,
  color,
  common,
  createSymbol,
  label,
  line,
  number,
  paint,
  path,
  polar,
  rect,
  text
} from '../widget-kit.mjs'

// 仪表与数值图元族：指针表、半圆表、圆环进度、条形进度、分段进度、竖直液位、
// 数值卡、双值对比、累计计数器、状态数值、四联仪表、差值数值、阈值刻度条与数值趋势条。
// 全部是纯模板几何：读数、档位与开度只由数值/布尔参数决定，
// 真实取数、阈值判定与报警联动交给宿主运行期（runtime.value）或事件绑定。

/**
 * 指针表类图元的刻度角度：0° 指正上方、顺时针为正。
 * 模板表达式没有 cos/sin，所以「第 n 档指针指哪」只能在建模板时算成常量，
 * 模板里用 `v-if="level === n"` 逐档挑一根。
 */
const FULL_STOPS = Array.from({ length: 21 }, (_, index) => -120 + index * 12)
const HALF_STOPS = Array.from({ length: 11 }, (_, index) => -90 + index * 18)
const RING_STOPS = Array.from({ length: 24 }, (_, index) => -180 + index * 15)

/** 指针：每一档一根线段，只有命中档位的那一根会进 parts。 */
const needle = (cx, cy, radius, stops, stroke = 'accentColor', width = 3) =>
  stops
    .map((degree, index) => {
      const [x, y] = polar(cx, cy, radius, degree)
      return `<line v-if="level === ${index + 1}" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" ${paint('stroke', stroke)} stroke-width="${width}"/>`
    })
    .join('')

/** 刻度线：每 5 格长刻度、其余短刻度，内外圈给定的那一段。 */
const scaleTicks = (cx, cy, short, long, stops, accent = 5) =>
  stops
    .map((degree, index) => {
      const inner = index % accent === 0 ? long : short
      const [x1, y1] = polar(cx, cy, inner, degree)
      const [x2, y2] = polar(cx, cy, long + 6, degree)
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${paint('stroke', 'borderColor')} stroke-width="${index % accent === 0 ? 2 : 1}"/>`
    })
    .join('')

/** 刻度数字：只标关键档位，避免小尺寸表盘写满数字。 */
const scaleLabels = (cx, cy, radius, stops, marks, size = 9) =>
  marks
    .map(([index, content]) => {
      const [x, y] = polar(cx, cy, radius, stops[index])
      return label(x, y + size / 3, content, 'mutedColor', size)
    })
    .join('')

/** 圆形指针表：240×200，21 档（0…100 每 5 一格），底部大号读数。 */
function dialGauge() {
  const width = 240
  const height = 200
  const cx = 120
  const cy = 88
  return path(arcPath(cx, cy, 70, -120, 120), 'none', 'borderColor', 4) +
    scaleTicks(cx, cy, 58, 64, FULL_STOPS) +
    scaleLabels(cx, cy, 80, FULL_STOPS, [[0, '0'], [5, '25'], [10, '50'], [15, '75'], [20, '100']]) +
    needle(cx, cy, 52, FULL_STOPS) +
    `<circle cx="${cx}" cy="${cy}" r="5" ${paint('fill', 'textColor')}/>` +
    label(cx, 166, `{{valueText}}`, 'textColor', 20) +
    label(cx, 186, `{{unit}}`, 'mutedColor', 10)
}

/** 半圆表：240×160，11 档（0…100 每 10 一格），适合仪表盘上一排并放。 */
function halfGauge() {
  const width = 240
  const height = 160
  const cx = 120
  const cy = 112
  return path(arcPath(cx, cy, 70, -90, 90), 'none', 'borderColor', 4) +
    scaleTicks(cx, cy, 58, 64, HALF_STOPS) +
    scaleLabels(cx, cy, 82, HALF_STOPS, [[0, '0'], [5, '50'], [10, '100']]) +
    needle(cx, cy, 52, HALF_STOPS) +
    `<circle cx="${cx}" cy="${cy}" r="5" ${paint('fill', 'textColor')}/>` +
    label(cx, 148, `{{valueText}}`, 'textColor', 20)
}

/** 圆环进度：160×160，24 段环形刻度从底部顺时针点亮，中心写读数。 */
function ringGauge() {
  const width = 160
  const height = 160
  const cx = 80
  const cy = 68
  const segments = RING_STOPS
    .map((degree, index) => {
      const d = arcPath(cx, cy, 56, degree + 2, degree + 13)
      return `<path v-if="level > ${index}" d="${d}" fill="none" ${paint('stroke', 'accentColor')} stroke-width="7"/>` +
        `<path v-else d="${d}" fill="none" stroke="#e4e7ed" stroke-width="7"/>`
    })
    .join('')
  return segments +
    `<circle cx="${cx}" cy="${cy}" r="42" ${paint('fill', 'background')}/>` +
    label(cx, cy + 8, `{{valueText}}`, 'textColor', 22) +
    label(cx, cy + 26, `{{unit}}`, 'mutedColor', 10) +
    label(cx, 148, `{{title}}`, 'mutedColor', 10)
}

/** 条形进度：300×76，轨道连续伸缩（不是分段），两端标量程。 */
function barGauge() {
  const width = 300
  const height = 76
  const travel = 'Max(0, Min(100, percent)) * 2.68'
  return label(64, 20, `{{title}}`, 'mutedColor', 11) +
    label(248, 20, `{{valueText}}`, 'textColor', 12) +
    rect(16, 34, 268, 14, '#eef0f3', 7) +
    `<rect x="16" y="34" height="14" rx="7" ${paint('fill', 'accentColor')} :width="${travel}"/>` +
    `<circle :cx="16 + ${travel}" cy="41" r="9" fill="#ffffff" ${paint('stroke', 'accentColor')} stroke-width="2"/>` +
    label(20, 66, `{{minText}}`, 'mutedColor', 9) +
    label(280, 66, `{{maxText}}`, 'mutedColor', 9)
}

/** 分段进度：300×48，20 格；前 12 格强调色、13–17 警告色、18–20 报警色。 */
function segmentGauge() {
  const width = 300
  const height = 48
  const blocks = Array.from({ length: 20 }, (_, index) => {
    const x = 16 + index * 14
    const fill = index < 12 ? 'accentColor' : index < 17 ? '#e6a23c' : '#e74c3c'
    return `<rect v-if="level > ${index}" x="${x}" y="8" width="12" height="20" rx="2" ${paint('fill', fill)}/>` +
      `<rect v-else x="${x}" y="8" width="12" height="20" rx="2" fill="#eef0f3"/>`
  }).join('')
  return blocks +
    label(48, 42, `{{title}}`, 'mutedColor', 9) +
    label(252, 42, `{{valueText}}`, 'textColor', 9)
}

/** 竖直液位：120×240，罐体 + 连续液面 + 右侧 0/50/100 刻度。 */
function levelGauge() {
  const width = 120
  const height = 240
  const fill = 'Max(0, Min(100, percent)) * 1.68'
  return label(48, 18, `{{title}}`, 'textColor', 10) +
    rect(24, 30, 48, 170, 'background', 6, 'borderColor', 1) +
    `<rect x="26" y="30" width="44" height="168" rx="4" fill="#f5f7fa"/>` +
    `<rect x="26" :y="198 - ${fill}" width="44" :height="${fill}" rx="4" ${paint('fill', 'accentColor')}/>` +
    `<line x1="72" y1="30" x2="78" y2="30" ${paint('stroke', 'borderColor')} stroke-width="1"/>` +
    `<line x1="72" y1="115" x2="78" y2="115" ${paint('stroke', 'borderColor')} stroke-width="1"/>` +
    `<line x1="72" y1="200" x2="78" y2="200" ${paint('stroke', 'borderColor')} stroke-width="1"/>` +
    label(90, 33, '100', 'mutedColor', 9) +
    label(90, 118, '50', 'mutedColor', 9) +
    label(90, 203, `{{minText}}`, 'mutedColor', 9) +
    label(60, 222, `{{valueText}}`, 'textColor', 13)
}

/** 数值卡：220×120，标题 + 大号读数 + 单位 + 一行变化说明。 */
function valueCard() {
  const width = 220
  const height = 120
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(110, 24, `{{title}}`, 'mutedColor', 11) +
    label(110, 68, `{{valueText}}`, 'textColor', 30) +
    label(110, 92, `{{unit}}`, 'mutedColor', 11) +
    label(110, 112, `{{deltaText}}`, 'mutedColor', 9)
}

/** 双值对比：300×110，左右两个读数中间一条分隔线，适合进/出口成对展示。 */
function valuePair() {
  const width = 300
  const height = 110
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(150, 20, `{{title}}`, 'mutedColor', 10) +
    `<line x1="150" y1="34" x2="150" y2="92" ${paint('stroke', 'borderColor')} stroke-width="1"/>` +
    label(80, 58, `{{leftValue}}`, 'textColor', 26) +
    label(80, 88, `{{leftTitle}}`, 'mutedColor', 10) +
    label(220, 58, `{{rightValue}}`, 'textColor', 26) +
    label(220, 88, `{{rightTitle}}`, 'mutedColor', 10)
}

/** 累计计数器：260×104，六位机械式数字，由 value 的十进制位直接取。 */
function counterGauge() {
  const width = 260
  const height = 104
  const digits = Array.from({ length: 6 }, (_, index) => {
    const weight = 10 ** (5 - index)
    const x = 24 + index * 36
    return rect(x, 26, 32, 44, 'background', 4, 'borderColor', 1) +
      label(x + 16, 58, `{{Int(value / ${weight}) % 10}}`, 'textColor', 26)
  }).join('')
  return label(130, 16, `{{title}}`, 'mutedColor', 10) + digits +
    label(130, 88, `{{unit}}`, 'mutedColor', 10)
}

/** 状态数值：240×96，左侧状态色条 + 大号读数 + 底部质量/状态说明。 */
function statusValue() {
  const width = 240
  const height = 96
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    rect(8, 8, 6, 80, 'statusColor', 3) +
    label(120, 22, `{{title}}`, 'mutedColor', 10) +
    label(108, 58, `{{valueText}}`, 'textColor', 28) +
    label(196, 58, `{{unit}}`, 'mutedColor', 12) +
    label(120, 84, `{{statusText}}`, 'statusColor', 10)
}

/** 四联仪表：320×180，四块小表各走自己的档位与读数。 */
function gaugeGrid() {
  const width = 320
  const height = 180
  const blocks = [86, 234]
  const rows = [52, 128]
  return rect(1, 1, width - 2, height - 2, 'background', 12, 'borderColor', 1) +
    rows.map((cy, rowIndex) => blocks.map((cx, columnIndex) => {
      const n = rowIndex * 2 + columnIndex + 1
      const segments = Array.from({ length: 8 }, (_, index) => {
        const from = -120 + index * 30
        const d = arcPath(cx, cy, 28, from + 2, from + 26)
        return `<path v-if="level${n} > ${index}" d="${d}" fill="none" ${paint('stroke', `levelColor${n}`)} stroke-width="5"/>` +
          `<path v-else d="${d}" fill="none" stroke="#e8eaee" stroke-width="5"/>`
      }).join('')
      return segments +
        label(cx, cy + 5, `{{value${n}}}`, 'textColor', 13) +
        label(cx, cy + 38, `{{name${n}}}`, 'mutedColor', 9)
    }).join('')).join('')
}

/** 差值数值：220×96，读数 + 涨跌箭头 + 变化量，箭头由 delta 的符号决定。 */
function deltaValue() {
  const width = 220
  const height = 96
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(110, 22, `{{title}}`, 'mutedColor', 10) +
    label(96, 58, `{{valueText}}`, 'textColor', 26) +
    `<polygon v-if="delta >= 0" points="152,50 162,50 157,40" ${paint('fill', 'upColor')}/>` +
    `<polygon v-if="delta < 0" points="152,42 162,42 157,52" ${paint('fill', 'downColor')}/>` +
    label(186, 58, `{{deltaText}}`, 'mutedColor', 12) +
    label(110, 82, `{{note}}`, 'mutedColor', 9)
}

/** 阈值刻度条：300×72，连续条 + 四条固定阈值线（下限/低/高/上限）。 */
function thresholdBar() {
  const width = 300
  const height = 72
  const travel = 'Max(0, Min(100, percent)) * 2.68'
  const marks = [[56.2, 'loloText'], [123.2, 'loText'], [203.6, 'hiText'], [257.2, 'hihiText']]
  return label(64, 18, `{{title}}`, 'mutedColor', 10) +
    label(250, 18, `{{valueText}}`, 'textColor', 11) +
    rect(16, 32, 268, 14, '#eef0f3', 7) +
    `<rect x="16" y="32" height="14" rx="7" ${paint('fill', 'accentColor')} :width="${travel}"/>` +
    marks.map(([x, key]) =>
      `<line x1="${x}" y1="28" x2="${x}" y2="50" ${paint('stroke', 'textColor')} stroke-width="1"/>` +
      label(x, 64, `{{${key}}}`, 'mutedColor', 8)
    ).join('')
}

/** 数值趋势条：260×96，读数 + 迷你折线 + 基线，给「当前值 + 近一小时走势」用。 */
function sparkValue() {
  const width = 260
  const height = 96
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(60, 20, `{{title}}`, 'mutedColor', 10) +
    label(200, 20, `{{valueText}}`, 'textColor', 13) +
    path('M 20 70 L 56 56 L 92 62 L 128 44 L 164 50 L 200 34 L 240 40', 'none', 'accentColor', 2) +
    line(20, 74, 240, 74, 'borderColor', 1) +
    label(130, 90, `{{note}}`, 'mutedColor', 8)
}

const dialProperties = [
  ...common,
  number('level', '档位 1-21', 11),
  text('valueText', '读数', '50.0'),
  text('unit', '单位', 'm³/h')
]
const halfProperties = [...common, number('level', '档位 1-11', 6), text('valueText', '读数', '50.0')]
const ringProperties = [
  ...common,
  number('level', '档位 1-24', 16),
  text('valueText', '读数', '68.5'),
  text('unit', '单位', '%'),
  text('title', '标题', '开度')
]
const barProperties = [
  ...common,
  number('percent', '百分比', 68),
  text('title', '标题', '出口流量'),
  text('valueText', '读数', '68.5 m³/h'),
  text('minText', '左端量程', '0'),
  text('maxText', '右端量程', '100')
]
const segmentProperties = [
  ...common,
  number('level', '档位 1-20', 14),
  text('title', '标题', '负荷'),
  text('valueText', '读数', '70%')
]
const levelProperties = [
  ...common,
  number('percent', '液位百分比', 62),
  text('title', '标题', '液位'),
  text('valueText', '读数', '62%'),
  text('minText', '底部量程', '0')
]
const cardProperties = [
  ...common,
  text('title', '标题', '出口压力'),
  text('valueText', '读数', '0.42'),
  text('unit', '单位', 'MPa'),
  text('deltaText', '变化说明', '较上一时段 +0.03')
]
const pairProperties = [
  ...common,
  text('title', '标题', '进出水对比'),
  text('leftValue', '左读数', '68.5'),
  text('leftTitle', '左标题', '进水'),
  text('rightValue', '右读数', '52.1'),
  text('rightTitle', '右标题', '出水')
]
const counterProperties = [
  ...common,
  number('value', '累计值', 128430),
  text('title', '标题', '累计处理量'),
  text('unit', '单位', 'm³')
]
const statusProperties = [
  ...common,
  color('statusColor', '状态颜色', '#18a058'),
  text('title', '标题', '溶解氧'),
  text('valueText', '读数', '6.8'),
  text('unit', '单位', 'mg/L'),
  text('statusText', '状态说明', '正常')
]
const gridProperties = [
  ...common,
  number('level1', '一档 1-8', 6),
  number('level2', '二档 1-8', 4),
  number('level3', '三档 1-8', 7),
  number('level4', '四档 1-8', 3),
  text('name1', '一名称', '进水'),
  text('name2', '二名称', '出水'),
  text('name3', '三名称', '加药'),
  text('name4', '四名称', '回流'),
  text('value1', '一读数', '68'),
  text('value2', '二读数', '52'),
  text('value3', '三读数', '81'),
  text('value4', '四读数', '34'),
  color('levelColor1', '一颜色', '#2f7cf6'),
  color('levelColor2', '二颜色', '#18a058'),
  color('levelColor3', '三颜色', '#e6a23c'),
  color('levelColor4', '四颜色', '#2f7cf6')
]
const deltaProperties = [
  ...common,
  color('upColor', '上升颜色', '#e74c3c'),
  color('downColor', '下降颜色', '#18a058'),
  number('delta', '变化量', 2.3),
  text('title', '标题', '瞬时流量'),
  text('valueText', '读数', '68.5'),
  text('deltaText', '变化文字', '2.3'),
  text('note', '说明', '较上一时段')
]
const thresholdProperties = [
  ...common,
  number('percent', '百分比', 62),
  text('title', '标题', 'pH 值'),
  text('valueText', '读数', '7.2'),
  text('loloText', '下限', 'LOLO'),
  text('loText', '低限', 'LO'),
  text('hiText', '高限', 'HI'),
  text('hihiText', '上限', 'HIHI')
]
const sparkProperties = [
  ...common,
  text('title', '标题', '出水浊度'),
  text('valueText', '读数', '0.42 NTU'),
  text('note', '说明', '近一小时')
]

const control = (id, name, width, height, source, properties) =>
  createSymbol({ category: '仪表·数值', id, name, width, height, source, properties })

export const GAUGE_WIDGET_CODES = {
  dial: 'gauge-dial',
  half: 'gauge-half',
  ring: 'gauge-ring',
  bar: 'gauge-bar',
  segment: 'gauge-segment',
  level: 'gauge-level',
  valueCard: 'gauge-value-card',
  valuePair: 'gauge-value-pair',
  counter: 'gauge-counter',
  statusValue: 'gauge-status-value',
  grid: 'gauge-grid',
  delta: 'gauge-delta',
  thresholdBar: 'gauge-threshold-bar',
  sparkValue: 'gauge-spark-value'
}

export const GAUGE_WIDGETS_PLUGIN = {
  id: 'gauge-widgets',
  symbols: [
    control(GAUGE_WIDGET_CODES.dial, '圆形指针表', 240, 200, dialGauge(), dialProperties),
    control(GAUGE_WIDGET_CODES.half, '半圆表', 240, 160, halfGauge(), halfProperties),
    control(GAUGE_WIDGET_CODES.ring, '圆环进度', 160, 160, ringGauge(), ringProperties),
    control(GAUGE_WIDGET_CODES.bar, '条形进度', 300, 76, barGauge(), barProperties),
    control(GAUGE_WIDGET_CODES.segment, '分段进度', 300, 48, segmentGauge(), segmentProperties),
    control(GAUGE_WIDGET_CODES.level, '竖直液位', 120, 240, levelGauge(), levelProperties),
    control(GAUGE_WIDGET_CODES.valueCard, '数值卡片', 220, 120, valueCard(), cardProperties),
    control(GAUGE_WIDGET_CODES.valuePair, '双值对比', 300, 110, valuePair(), pairProperties),
    control(GAUGE_WIDGET_CODES.counter, '累计计数器', 260, 104, counterGauge(), counterProperties),
    control(GAUGE_WIDGET_CODES.statusValue, '状态数值', 240, 96, statusValue(), statusProperties),
    control(GAUGE_WIDGET_CODES.grid, '四联仪表', 320, 180, gaugeGrid(), gridProperties),
    control(GAUGE_WIDGET_CODES.delta, '差值数值', 220, 96, deltaValue(), deltaProperties),
    control(GAUGE_WIDGET_CODES.thresholdBar, '阈值刻度条', 300, 72, thresholdBar(), thresholdProperties),
    control(GAUGE_WIDGET_CODES.sparkValue, '数值趋势条', 260, 96, sparkValue(), sparkProperties)
  ]
}
