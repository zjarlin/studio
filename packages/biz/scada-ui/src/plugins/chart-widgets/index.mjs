import {
  color,
  common,
  createSymbol,
  label,
  line,
  number,
  paint,
  polar,
  rect,
  round2,
  text,
  wedgePath
} from '../widget-kit.mjs'

// 趋势·图表图元族：折线、面积、双序列、柱状、条形排行、堆叠柱、饼图、环形占比、
// 玫瑰图、占比条、雷达图、散点、热力格与时段甘特。
// 与 `gauge-widgets` 的分工：那边是「单个读数 + 量程刻度」，这边是「多值序列 + 坐标轴」。
// 与 `composite-widgets` 的趋势卡片的分工：那边折线是固定装饰，这里的折线、柱高、
// 扇区与雷达顶点都由参数实时求值，改数值就会变形。
// 全部是纯模板几何：不发请求、不读网络、不执行脚本，采样序列由宿主写入参数。

/**
 * 图表里的数值参数统一按 0…100 归一，再乘比例尺换成像素。
 * 表达式白名单没有 cos/sin，也没有任意函数调用，所以动态坐标一律写成
 * `'x,' + (y 表达式)` 的字符串拼接，由模板求值器算成 points / d。
 */
const clamp = (key) => `Max(0, Min(100, ${key}))`

/** 纵坐标：0 → bottom，100 → bottom - 100×scale。 */
const yOf = (key, bottom, scale) => `${bottom} - (${clamp(key)}) * ${scale}`

/** 绘图区横向等分点，两端都落在网格线上。 */
const columns = (left, right, count) =>
  Array.from({ length: count }, (_, index) => round2(left + ((right - left) * index) / (count - 1)))

/** 动态折线：每个点写成 `'x,' + (y)`，再用空格拼成 points。 */
const dynPolyline = (points, stroke = 'accentColor', width = 2) =>
  `<polyline :points="${points.map(([x, y]) => `'${x},' + (${y})`).join(" + ' ' + ")}" fill="none" ${paint('stroke', stroke)} stroke-width="${width}"/>`

/** 静态折线：网格与轴线用它，坐标在建模板时就算好。 */
const flatPolyline = (points, stroke = 'borderColor', width = 1) =>
  `<polyline points="${points.map(([x, y]) => `${x},${y}`).join(' ')}" fill="none" ${paint('stroke', stroke)} stroke-width="${width}"/>`

/** 面积填充：从左下角起串起各数据点，再回右下角闭合。 */
const dynArea = (points, bottom) =>
  `'M ${points[0][0]} ${bottom}'` +
  points.map(([x, y]) => ` + ' L ${x} ' + (${y})`).join('') +
  ` + ' L ${points[points.length - 1][0]} ${bottom} Z'`

/** 纵向随值伸缩的矩形：柱状、堆叠与热力格共用。 */
const dynRect = (x, width, yExpr, heightExpr, fill, radius = 0) =>
  `<rect x="${x}" width="${width}"${radius ? ` rx="${radius}"` : ''} :y="${yExpr}" :height="${heightExpr}" ${paint('fill', fill)}/>`

/** 横向随值伸缩的矩形：条形排行、占比条与甘特共用。 */
const dynBar = (xExpr, y, height, widthExpr, fill, radius = 0) =>
  `<rect${radius ? ` rx="${radius}"` : ''} :x="${xExpr}" y="${y}" height="${height}" :width="${widthExpr}" ${paint('fill', fill)}/>`

/** 图元卡片底：标题条 + 强调线 + 外边框，与组合控件的卡片同一套层级。 */
const frame = (width, height, title) =>
  rect(1, 1, width - 2, height - 2, 'background', 10) +
  rect(1, 1, width - 2, 40, '#f8fafc', 9) +
  rect(10, 1, width - 20, 3, 'accentColor', 2) +
  line(1, 41, width - 1, 41) +
  rect(1, 1, width - 2, height - 2, 'none', 10, 'borderColor', 1) +
  label(width / 2, 26, `{{${title}}}`, 'textColor', 14)

/** 横向网格与左侧量程：0…100 分成四档，读数自上而下递减。 */
const yGrid = (left, right, top, bottom) =>
  [100, 75, 50, 25, 0]
    .map((value, index) => {
      const y = round2(top + ((bottom - top) * index) / 4)
      return line(left, y, right, y, '#f0f1f5') + label(left - 12, y + 3, String(value), 'mutedColor', 9)
    })
    .join('')

/** 时间轴三标签：左端、中间、右端，y 是基线。 */
const timeline = (left, middle, right, y, names = ['startText', 'midText', 'endText']) =>
  label(left, y, `{{${names[0]}}}`, 'mutedColor', 9) +
  label(middle, y, `{{${names[1]}}}`, 'mutedColor', 9) +
  label(right, y, `{{${names[2]}}}`, 'mutedColor', 9)

/**
 * 图例一项：色条在左、文字在右。
 * 文字按 `text-anchor="middle"` 排版，所以中心点要比色条右端再往右让出半个标签宽；
 * 四个字的图例约 36px 宽，中心放在 cx + 8 才不会压到色条。
 */
const legendAt = (cx, y, colorName, textName) =>
  line(cx - 32, y - 3, cx - 20, y - 3, colorName, 3) +
  label(cx + 8, y, `{{${textName}}}`, 'mutedColor', 9)

// ---------- 折线族 ----------

/** 六个采样点的折线趋势：绘图区五档网格 + 圆点标记。 */
function lineChart() {
  const width = 360
  const height = 220
  const left = 52
  const right = 332
  const top = 68
  const bottom = 168
  const xs = columns(left, right, 6)
  const points = xs.map((x, index) => [x, yOf(`v${index + 1}`, bottom, 1)])
  return frame(width, height, 'title') +
    yGrid(left, right, top, bottom) +
    label(316, 26, `{{valueText}}`, 'textColor', 11) +
    dynPolyline(points, 'accentColor', 2) +
    xs.map((x, index) => `<circle cx="${x}" :cy="${yOf(`v${index + 1}`, bottom, 1)}" r="4" ${paint('fill', 'accentColor')}/>`).join('') +
    line(left, bottom, right, bottom, 'borderColor', 1) +
    timeline(left, 192, right, 186) +
    legendAt(78, 204, 'accentColor', 'legendText') +
    label(316, 204, `{{unit}}`, 'mutedColor', 9)
}

/** 面积趋势：折线下方铺一层浅色填充，其余与折线趋势一致。 */
function areaChart() {
  const width = 360
  const height = 220
  const left = 52
  const right = 332
  const top = 68
  const bottom = 168
  const xs = columns(left, right, 6)
  const points = xs.map((x, index) => [x, yOf(`v${index + 1}`, bottom, 1)])
  return frame(width, height, 'title') +
    yGrid(left, right, top, bottom) +
    label(316, 26, `{{valueText}}`, 'textColor', 11) +
    `<path :d="${dynArea(points, bottom)}" ${paint('fill', 'areaColor')}/>` +
    dynPolyline(points, 'accentColor', 2) +
    line(left, bottom, right, bottom, 'borderColor', 1) +
    timeline(left, 192, right, 186) +
    legendAt(78, 204, 'accentColor', 'legendText')
}

/** 双序列趋势：两条折线各走自己的六个点，图例分两色。 */
function multiLineChart() {
  const width = 380
  const height = 240
  const left = 56
  const right = 356
  const top = 72
  const bottom = 176
  const xs = columns(left, right, 6)
  const first = xs.map((x, index) => [x, yOf(`v${index + 1}`, bottom, 1)])
  const second = xs.map((x, index) => [x, yOf(`w${index + 1}`, bottom, 1)])
  return frame(width, height, 'title') +
    yGrid(left, right, top, bottom) +
    label(334, 26, `{{valueText}}`, 'textColor', 11) +
    dynPolyline(second, 'secondColor', 2) +
    dynPolyline(first, 'accentColor', 2) +
    line(left, bottom, right, bottom, 'borderColor', 1) +
    timeline(left, 206, right, 194) +
    legendAt(84, 214, 'accentColor', 'legend1') +
    legendAt(212, 214, 'secondColor', 'legend2')
}

// ---------- 柱状族 ----------

/** 柱状图：六根柱子高度随数值伸缩，柱顶标原始值。 */
function barChart() {
  const width = 360
  const height = 220
  const left = 52
  const right = 332
  const top = 68
  const bottom = 168
  const scale = 0.9
  const bars = columns(56, 312, 6)
  return frame(width, height, 'title') +
    yGrid(left, right, top, bottom) +
    bars.map((x, index) => {
      const key = `v${index + 1}`
      return dynRect(x - 13, 26, yOf(key, bottom, scale), `(${clamp(key)}) * ${scale}`, 'accentColor', 3) +
        `<text x="${x}" :y="${yOf(key, bottom, scale)} - 6" font-size="9" ${paint('fill', 'mutedColor')}>{{${key}}}</text>`
    }).join('') +
    line(left, bottom, right, bottom, 'borderColor', 1) +
    timeline(56, 194, 312, 186)
}

/** 条形排行：五条横条各自伸缩，左名称、右读数。 */
function barHorizontalChart() {
  const width = 360
  const height = 220
  const rows = [74, 102, 130, 158, 186]
  return frame(width, height, 'title') +
    rows.map((y, index) => {
      const key = `v${index + 1}`
      return label(46, y + 4, `{{n${index + 1}}}`, 'textColor', 10) +
        rect(104, y - 9, 208, 18, '#eef0f3', 9) +
        dynBar('104', y - 9, 18, `(${clamp(key)}) * 2.08`, `color${index + 1}`, 9) +
        `<text x="336" :y="${y + 4}" font-size="10" ${paint('fill', 'mutedColor')}>{{${key}}}</text>`
    }).join('')
}

/** 堆叠柱：四根柱子各分三段，底段在下，段高各自随参数变化。 */
function stackChart() {
  const width = 360
  const height = 220
  const left = 52
  const right = 332
  const top = 68
  const bottom = 168
  const scale = 0.3
  const bars = columns(88, 304, 4)
  // 累计高度必须整体加括号：`168 - a + b + c` 会被算成 `(168 - a) + b + c`，
  // 段位会一路往下漂，越过基线掉出绘图区。
  const stack = (x, n) => {
    const low = `(${clamp(`c${n}`)}) * ${scale}`
    const mid = `((${clamp(`c${n}`)}) * ${scale} + (${clamp(`b${n}`)}) * ${scale})`
    const all = `((${clamp(`c${n}`)}) * ${scale} + (${clamp(`b${n}`)}) * ${scale} + (${clamp(`a${n}`)}) * ${scale})`
    return dynRect(x - 26, 52, `${bottom} - ${low}`, low, 'thirdColor', 2) +
      dynRect(x - 26, 52, `${bottom} - ${mid}`, `(${clamp(`b${n}`)}) * ${scale}`, 'secondColor', 2) +
      dynRect(x - 26, 52, `${bottom} - ${all}`, `(${clamp(`a${n}`)}) * ${scale}`, 'accentColor', 2)
  }
  return frame(width, height, 'title') +
    yGrid(left, right, top, bottom) +
    bars.map((x, index) => stack(x, index + 1)).join('') +
    line(left, bottom, right, bottom, 'borderColor', 1) +
    timeline(88, 196, 304, 186) +
    legendAt(84, 206, 'accentColor', 'legend1') +
    legendAt(190, 206, 'secondColor', 'legend2') +
    legendAt(296, 206, 'thirdColor', 'legend3')
}

// ---------- 占比族 ----------

/**
 * 饼图扇区：角度与半径恒定，只有颜色按累计占比逐块挑选。
 * 60 块 × 6° 把占比量化到 1.67%，视觉上就是一条平滑的分界；
 * 真正的角度运算需要 cos/sin，白名单里没有，所以走「固定扇区 + 累计阈值着色」。
 */
const PIE_SLICES = 60
const PIE_STEP = 100 / PIE_SLICES

const pieFill = (mid) => {
  const m = round2(mid)
  return `(${m} < p1 ? color1 : (${m} < p1 + p2 ? color2 : (${m} < p1 + p2 + p3 ? color3 : (${m} < p1 + p2 + p3 + p4 ? color4 : emptyColor))))`
}

const pieWedges = (cx, cy, radius) =>
  Array.from({ length: PIE_SLICES }, (_, index) => {
    const from = -90 + index * 6
    const mid = index * PIE_STEP + PIE_STEP / 2
    return `<path d="${wedgePath(cx, cy, radius, from, from + 6)}" ${paint('fill', pieFill(mid))}/>`
  }).join('')

/** 饼图：四个占比决定四段扇区分界，底部四个图例（色条 + 名称）。 */
function pieChart() {
  return frame(260, 240, 'title') +
    pieWedges(130, 112, 78) +
    legendAt(46, 226, 'color1', 'label1') +
    legendAt(106, 226, 'color2', 'label2') +
    legendAt(166, 226, 'color3', 'label3') +
    legendAt(226, 226, 'color4', 'label4')
}

/** 环形占比：同一套扇区 + 中心留白，中间写合计与单位。 */
function donutChart() {
  const cx = 130
  const cy = 112
  return frame(260, 240, 'title') +
    pieWedges(cx, cy, 78) +
    `<circle cx="${cx}" cy="${cy}" r="44" ${paint('fill', 'background')}/>` +
    label(cx, cy + 6, `{{valueText}}`, 'textColor', 18) +
    label(cx, cy + 24, `{{unit}}`, 'mutedColor', 9) +
    legendAt(46, 226, 'color1', 'label1') +
    legendAt(106, 226, 'color2', 'label2') +
    legendAt(166, 226, 'color3', 'label3') +
    legendAt(226, 226, 'color4', 'label4')
}

/** 玫瑰图的极坐标端点：角度固定，半径由参数表达式给出。 */
const radialPoint = (cx, cy, degree, radiusExpr) => {
  const radian = (degree * Math.PI) / 180
  return [
    `${cx} + (${round2(Math.sin(radian))}) * (${radiusExpr})`,
    `${cy} - (${round2(Math.cos(radian))}) * (${radiusExpr})`
  ]
}

/** 玫瑰扇区：圆心 → 弧起点 → 弧终点，弧半径随参数变化。 */
const roseSector = (cx, cy, from, to, radiusExpr, fill) => {
  const [x1, y1] = radialPoint(cx, cy, from, radiusExpr)
  const [x2, y2] = radialPoint(cx, cy, to, radiusExpr)
  const d = `'M ${cx} ${cy} L ' + (${x1}) + ' ' + (${y1}) + ' A ' + (${radiusExpr}) + ' ' + (${radiusExpr}) + ' 0 0 1 ' + (${x2}) + ' ' + (${y2}) + ' Z'`
  return `<path :d="${d}" ${paint('fill', fill)}/>`
}

/** 玫瑰图：六个 60° 扇区，半径随各自数值伸缩（南丁格尔玫瑰图）。 */
function roseChart() {
  const cx = 110
  // 圆心避开 1…41 的标题带：扇形最大半径 66，标签半径 78。
  // 正上方标签的基线是 cy - 78 + 3，字顶 = 基线 - 9，取 cy = 132 让字顶落在 48，不压标题带边框。
  const cy = 132
  return frame(220, 220, 'title') +
    Array.from({ length: 6 }, (_, index) => {
      const from = -90 + index * 60
      return roseSector(cx, cy, from, from + 60, `20 + (${clamp(`v${index + 1}`)}) * 0.46`, `color${(index % 4) + 1}`)
    }).join('') +
    Array.from({ length: 6 }, (_, index) => {
      const [x, y] = polar(cx, cy, 78, -60 + index * 60)
      return label(x, y + 3, `{{t${index + 1}}}`, 'mutedColor', 8)
    }).join('')
}

/** 占比条：一条 100% 堆叠横条，四段宽度按占比累加，下面配图例。 */
function shareChart() {
  const scale = 2.6
  const widthOf = (key) => `(${clamp(key)}) * ${scale}`
  const startAt = (count) =>
    count === 0 ? '20' : `20${Array.from({ length: count }, (_, index) => ` + ${widthOf(`p${index + 1}`)}`).join('')}`
  return frame(300, 96, 'title') +
    rect(20, 48, 260, 20, '#eef0f3', 5) +
    Array.from({ length: 4 }, (_, index) =>
      dynBar(startAt(index), 48, 20, widthOf(`p${index + 1}`), `color${index + 1}`, index === 0 || index === 3 ? 5 : 0)
    ).join('') +
    Array.from({ length: 4 }, (_, index) =>
      legendAt(48 + index * 68, 86, `color${index + 1}`, `label${index + 1}`)
    ).join('')
}

// ---------- 雷达 / 散点 / 热力 ----------

/** 雷达图五轴的单位向量：角度固定，长度由各自数值决定。 */
const RADAR_AXES = [-90, -18, 54, 126, 198].map((degree) => {
  const radian = (degree * Math.PI) / 180
  return { degree, ux: round2(Math.sin(radian)), uy: round2(-Math.cos(radian)) }
})

/** 雷达图：三层网格 + 五条轴线 + 数据多边形，顶点随参数外扩/内收。 */
function radarChart() {
  const width = 260
  const height = 240
  const cx = 130
  // 五轴从正上方起算，最下方那条轴在 198°（几乎正下）。
  // 取 cy = 142、网格半径 72、标签半径 86：顶部标签字顶 47 不压标题带，
  // 底部标签字底 225.6 不贴卡片下沿。
  const cy = 142
  const radius = 72
  const rings = [72, 54, 36, 18]
    .map((r) => flatPolyline(RADAR_AXES.map(({ degree }) => polar(cx, cy, r, degree)), 'borderColor', 1))
    .join('')
  const spokes = RADAR_AXES.map(({ degree }) => line(cx, cy, ...polar(cx, cy, radius, degree), 'borderColor', 1)).join('')
  const reach = (key) => `((${clamp(key)}) / 100)`
  const points = RADAR_AXES.map(({ ux, uy }, index) => {
    const value = reach(`v${index + 1}`)
    return [`${cx} + (${round2(ux * radius)}) * ${value}`, `${cy} + (${round2(uy * radius)}) * ${value}`]
  })
  return frame(width, height, 'title') +
    rings +
    spokes +
    `<polygon :points="${points.map(([x, y]) => `(${x}) + ' ' + (${y})`).join(" + ' ' + ")}" ${paint('fill', 'areaColor')} ${paint('stroke', 'accentColor')} stroke-width="2"/>` +
    RADAR_AXES.map(({ degree }, index) => {
      const [x, y] = polar(cx, cy, 86, degree)
      return label(x, y + 3, `{{name${index + 1}}}`, 'mutedColor', 9)
    }).join('')
}

/** 散点图：七个采样点固定在横轴上，纵向随数值落点。 */
function scatterChart() {
  const width = 340
  const height = 220
  const left = 52
  const right = 312
  const top = 68
  const bottom = 168
  const xs = columns(left, right, 7)
  return frame(width, height, 'title') +
    yGrid(left, right, top, bottom) +
    label(298, 26, `{{valueText}}`, 'textColor', 11) +
    xs.map((x, index) => `<circle cx="${x}" :cy="${yOf(`v${index + 1}`, bottom, 1)}" r="5" ${paint('fill', 'accentColor')}/>`).join('') +
    line(left, bottom, right, bottom, 'borderColor', 1) +
    timeline(left, 182, right, 186)
}

/** 热力格：4×3 共 12 格，按 34 / 67 两条阈值分三档配色，格内写原值。 */
function heatmapChart() {
  const width = 340
  const height = 220
  const cellWidth = 56
  const cellHeight = 44
  const columnsX = [62, 128, 194, 260]
  const rowsY = [62, 112, 162]
  return frame(width, height, 'title') +
    rowsY.map((y, row) =>
      columnsX.map((x, column) => {
        const key = `h${row * 4 + column + 1}`
        const fill = `(${key} >= 67 ? highColor : (${key} >= 34 ? midColor : lowColor))`
        return rect(x - cellWidth / 2, y, cellWidth, cellHeight, '#f5f7fa', 4) +
          `<rect x="${x - cellWidth / 2}" y="${y}" width="${cellWidth}" height="${cellHeight}" rx="4" ${paint('fill', fill)}/>` +
          label(x, y + 29, `{{Fixed(${key}, 0)}}`, 'cellTextColor', 12)
      }).join('')
    ).join('') +
    legendAt(96, 216, 'lowColor', 'lowText') +
    legendAt(170, 216, 'midColor', 'midText') +
    legendAt(244, 216, 'highColor', 'highText')
}

// ---------- 时段 ----------

/** 时段甘特：四条任务条，起点与长度各自独立，右端不越出时间轴。 */
function ganttChart() {
  const width = 380
  const height = 200
  const axisLeft = 120
  const axisRight = 356
  const scale = 2.36
  const rows = [72, 104, 136, 168]
  return frame(width, height, 'title') +
    [120, 238, 356].map((x) => line(x, 56, x, 178, '#f0f1f5')).join('') +
    rows.map((y, index) => {
      const n = index + 1
      const start = `(${clamp(`start${n}`)}) * ${scale}`
      const span = `Max(0, Min(100 - (${clamp(`start${n}`)}), ${clamp(`dur${n}`)})) * ${scale}`
      return label(60, y + 4, `{{task${n}}}`, 'textColor', 10) +
        rect(axisLeft, y - 8, axisRight - axisLeft, 16, '#f4f6f9', 4) +
        dynBar(`${axisLeft} + ${start}`, y - 8, 16, span, `color${n}`, 4)
    }).join('') +
    timeline(axisLeft, 238, axisRight, 192)
}

// ---------- 属性组 ----------

/** 一组序列数值：折线点、柱高与格子统一按 `v1…vn` 命名。 */
const series = (prefix, defaults, label10Prefix) =>
  defaults.map((value, index) => number(`${prefix}${index + 1}`, `${label10Prefix}${index + 1}`, value))

const lineProperties = [
  ...common,
  text('title', '标题', '流量趋势'),
  text('valueText', '当前读数', '68.5'),
  text('unit', '单位', 'm³/h'),
  text('legendText', '图例文字', '瞬时流量'),
  text('startText', '左端时间', '08:00'),
  text('midText', '中间时间', '11:00'),
  text('endText', '右端时间', '14:00'),
  ...series('v', [42, 58, 51, 74, 66, 82], '采样')
]
const areaProperties = [
  ...lineProperties,
  color('areaColor', '填充色', '#dbe9ff')
]
const multiLineProperties = [
  ...common,
  color('secondColor', '副序列颜色', '#18a058'),
  text('title', '标题', '进出水对比'),
  text('valueText', '当前读数', '68.5 / 52.1'),
  text('legend1', '主图例', '进水'),
  text('legend2', '副图例', '出水'),
  text('startText', '左端时间', '08:00'),
  text('midText', '中间时间', '11:00'),
  text('endText', '右端时间', '14:00'),
  ...series('v', [52, 64, 58, 76, 70, 84], '主序列'),
  ...series('w', [44, 50, 46, 55, 53, 60], '副序列')
]
const barProperties = [
  ...common,
  text('title', '标题', '时段产量'),
  text('startText', '左端标签', '一班'),
  text('midText', '中间标签', '二班'),
  text('endText', '右端标签', '三班'),
  ...series('v', [42, 58, 51, 74, 66, 82], '柱')
]
const barHorizontalProperties = [
  ...common,
  color('color1', '一条颜色', '#2f7cf6'),
  color('color2', '二条颜色', '#18a058'),
  color('color3', '三条颜色', '#e6a23c'),
  color('color4', '四条颜色', '#8e9aaf'),
  color('color5', '五条颜色', '#7c5cff'),
  text('title', '标题', '处理量排行'),
  ...['进水', '出水', '加药', '回流', '补水'].map((value, index) => text(`n${index + 1}`, `名称${index + 1}`, value)),
  ...series('v', [86, 72, 54, 41, 28], '数值')
]
const stackProperties = [
  ...common,
  color('secondColor', '中段颜色', '#18a058'),
  color('thirdColor', '底段颜色', '#e6a23c'),
  text('title', '标题', '构成对比'),
  text('legend1', '上段图例', '上段'),
  text('legend2', '中段图例', '中段'),
  text('legend3', '底段图例', '底段'),
  text('startText', '左端标签', '一班'),
  text('midText', '中间标签', '二班'),
  text('endText', '右端标签', '三班'),
  ...series('a', [62, 54, 66, 48], '上段'),
  ...series('b', [54, 62, 48, 58], '中段'),
  ...series('c', [44, 50, 54, 62], '底段')
]
const sliceColors = [
  color('color1', '一段颜色', '#2f7cf6'),
  color('color2', '二段颜色', '#18a058'),
  color('color3', '三段颜色', '#e6a23c'),
  color('color4', '四段颜色', '#8e9aaf')
]
const sliceLabels = ['进水', '出水', '加药', '回流']
const sliceShares = [46, 24, 18, 12]
const shareProperties = [
  ...common,
  ...sliceColors,
  text('title', '标题', '占比构成'),
  ...sliceShares.map((value, index) => number(`p${index + 1}`, `占比${index + 1}`, value)),
  ...sliceLabels.map((value, index) => text(`label${index + 1}`, `图例${index + 1}`, value))
]
const pieProperties = [
  ...shareProperties,
  color('emptyColor', '空余颜色', '#eef0f3')
]
const donutProperties = [
  ...pieProperties,
  text('valueText', '中心读数', '100%'),
  text('unit', '中心单位', '合计')
]
const roseProperties = [
  ...common,
  ...sliceColors,
  text('title', '标题', '指标分布'),
  ...series('v', [82, 64, 74, 48, 58, 70], '半径'),
  ...['进水', '出水', '加药', '回流', '补水', '排泥'].map((value, index) => text(`t${index + 1}`, `标签${index + 1}`, value))
]
const radarProperties = [
  ...common,
  color('areaColor', '填充色', '#e8f1ff'),
  text('title', '标题', '综合评分'),
  ...series('v', [82, 66, 74, 52, 60], '指标'),
  ...['水质', '能耗', '产能', '稳定', '维护'].map((value, index) => text(`name${index + 1}`, `轴名${index + 1}`, value))
]
const scatterProperties = [
  ...common,
  text('title', '标题', '采样散点'),
  text('valueText', '当前读数', '68.5'),
  text('startText', '左端标签', '08:00'),
  text('midText', '中间标签', '11:00'),
  text('endText', '右端标签', '14:00'),
  ...series('v', [42, 58, 51, 74, 66, 82, 70], '点位')
]
const heatmapProperties = [
  ...common,
  color('lowColor', '低档颜色', '#dbead8'),
  color('midColor', '中档颜色', '#f6e2b3'),
  color('highColor', '高档颜色', '#f2c4c4'),
  color('cellTextColor', '格内文字', '#303133'),
  text('title', '标题', '时段负荷'),
  text('lowText', '低档图例', '低'),
  text('midText', '中档图例', '中'),
  text('highText', '高档图例', '高'),
  ...series('h', [18, 42, 68, 88, 35, 55, 74, 92, 12, 28, 48, 66], '格')
]
const ganttProperties = [
  ...common,
  color('color1', '一条颜色', '#2f7cf6'),
  color('color2', '二条颜色', '#18a058'),
  color('color3', '三条颜色', '#e6a23c'),
  color('color4', '四条颜色', '#8e9aaf'),
  text('title', '标题', '运行时段'),
  text('startText', '左端时间', '00:00'),
  text('midText', '中间时间', '12:00'),
  text('endText', '右端时间', '24:00'),
  ...['1# 泵', '2# 泵', '加药', '回流'].map((value, index) => text(`task${index + 1}`, `任务${index + 1}`, value)),
  ...series('start', [10, 30, 45, 62], '起点'),
  ...series('dur', [42, 28, 30, 22], '时长')
]

const chart = (id, name, width, height, source, properties) =>
  createSymbol({ category: '趋势·图表', id, name, width, height, source, properties })

export const CHART_WIDGET_CODES = {
  line: 'chart-line',
  area: 'chart-area',
  multiLine: 'chart-multi-line',
  bar: 'chart-bar',
  barHorizontal: 'chart-bar-horizontal',
  stack: 'chart-stack',
  pie: 'chart-pie',
  donut: 'chart-donut',
  rose: 'chart-rose',
  share: 'chart-share',
  radar: 'chart-radar',
  scatter: 'chart-scatter',
  heatmap: 'chart-heatmap',
  gantt: 'chart-gantt'
}

export const CHART_WIDGETS_PLUGIN = {
  id: 'chart-widgets',
  symbols: [
    chart(CHART_WIDGET_CODES.line, '折线趋势', 360, 220, lineChart(), lineProperties),
    chart(CHART_WIDGET_CODES.area, '面积趋势', 360, 220, areaChart(), areaProperties),
    chart(CHART_WIDGET_CODES.multiLine, '双序列趋势', 380, 240, multiLineChart(), multiLineProperties),
    chart(CHART_WIDGET_CODES.bar, '柱状图', 360, 220, barChart(), barProperties),
    chart(CHART_WIDGET_CODES.barHorizontal, '条形排行', 360, 220, barHorizontalChart(), barHorizontalProperties),
    chart(CHART_WIDGET_CODES.stack, '堆叠柱', 360, 220, stackChart(), stackProperties),
    chart(CHART_WIDGET_CODES.pie, '饼图', 260, 240, pieChart(), pieProperties),
    chart(CHART_WIDGET_CODES.donut, '环形占比', 260, 240, donutChart(), donutProperties),
    chart(CHART_WIDGET_CODES.rose, '玫瑰图', 220, 220, roseChart(), roseProperties),
    chart(CHART_WIDGET_CODES.share, '占比条', 300, 96, shareChart(), shareProperties),
    chart(CHART_WIDGET_CODES.radar, '雷达图', 260, 240, radarChart(), radarProperties),
    chart(CHART_WIDGET_CODES.scatter, '散点图', 340, 220, scatterChart(), scatterProperties),
    chart(CHART_WIDGET_CODES.heatmap, '热力格', 340, 220, heatmapChart(), heatmapProperties),
    chart(CHART_WIDGET_CODES.gantt, '时段甘特', 380, 200, ganttChart(), ganttProperties)
  ]
}
