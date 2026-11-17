import {
  boolean,
  color,
  common,
  createSymbol,
  label,
  line,
  number,
  paint,
  path,
  rect,
  text
} from '../widget-kit.mjs'

// 指示灯图元族：单灯、方形灯、带标签灯、三色塔灯、灯板、闪烁灯、状态胶囊、
// 阀位指示、运行停止牌、声光报警器、光带、状态矩阵、圆点状态与迷你塔灯。
// 全部是纯模板几何：亮/灭只由布尔参数或序号参数决定，取数与联动交给宿主。

/** 坐标保留两位：三角函数算出来的弧线端点不需要更多精度，也避免模板里出现长小数。 */
const n1 = (value) => Math.round(value * 100) / 100

/** 圆珠灯的灭态统一回落灰底，避免「没点亮」看起来像另一个色号。 */
const OFF_FILL = '#eef0f3'
const OFF_STROKE = '#c8c9cc'

/**
 * 圆形灯珠：`on` 传的是模板表达式（例如 `lit` 或 `red`），不是布尔值——
 * 这里只负责把它拼进 :fill / :stroke，真正求值在图元模板那一侧。
 */
const lamp = (cx, cy, r, on, lightColor = 'okColor', ring = 2) =>
  // `on` 必须整体加括号：传进来的是 `open ? false : true` 这类三元，不加括号会按
  // 「? :」右结合重新分组，第二盏灯直接画不出来。
  `<circle cx="${cx}" cy="${cy}" r="${r}" ${paint('fill', `(${on}) ? ${lightColor} : '${OFF_FILL}'`)} ` +
  `${paint('stroke', `(${on}) ? ${lightColor} : '${OFF_STROKE}'`)} stroke-width="${ring}"/>` +
  `<circle cx="${cx}" cy="${cy}" r="${n1(r * 0.55)}" ${paint('fill', `(${on}) ? '#ffffff' : '${OFF_STROKE}'`)}/>`

/** 圆形指示灯：单灯 + 下方说明，配电柜面板上最常见的一格。 */
function roundLight() {
  const width = 72
  const height = 72
  return lamp(36, 33, 18, 'lit', 'lightColor', 3) +
    label(36, 66, `{{label}}`, 'textColor', 11)
}

/** 方形指示灯：带外框的方形灯，和圆形灯并排时更容易区分回路。 */
function squareLight() {
  const width = 72
  const height = 72
  return rect(18, 14, 36, 36, "lit ? lightColor : '#eef0f3'", 4, "lit ? lightColor : '#c8c9cc'", 2) +
    rect(27, 23, 18, 18, "lit ? '#ffffff' : '#c8c9cc'", 2) +
    label(36, 66, `{{label}}`, 'textColor', 11)
}

/** 带标签指示灯：灯在左、文字在右，适合排成一列表格化的状态位。 */
function labeledLight() {
  const width = 132
  const height = 48
  return lamp(24, 24, 12, 'lit', 'lightColor', 2) +
    label(78, 29, `{{label}}`, 'textColor', 11)
}

/** 三色塔灯：红/黄/绿三盏独立点亮，底部带安装座。 */
function towerLight() {
  const width = 80
  const height = 180
  // 半径 18 + 间距 42：相邻灯环之间留 6px，堆叠时不会看起来像一颗连体灯。
  return lamp(40, 30, 18, 'red', 'stopColor', 3) +
    lamp(40, 72, 18, 'amber', 'warnColor', 3) +
    lamp(40, 114, 18, 'green', 'okColor', 3) +
    rect(34, 140, 12, 12, 'mutedColor', 2) +
    rect(14, 152, 52, 22, 'mutedColor', 4)
}

/** 迷你塔灯：同样三盏，尺寸缩到半高，给窄边栏用。 */
function miniTower() {
  const width = 52
  const height = 130
  return lamp(26, 22, 14, 'red', 'stopColor', 2) +
    lamp(26, 54, 14, 'amber', 'warnColor', 2) +
    lamp(26, 86, 14, 'green', 'okColor', 2) +
    rect(10, 106, 32, 18, 'mutedColor', 3)
}

/** 指示灯面板：两行三列，每格「灯 + 文字」，一眼看清六路状态。 */
function lightPanel() {
  const width = 280
  const height = 140
  // 两行三列：灯珠 x 固定 20/113/206，文字中心在灯右侧 42px 处。
  const cells = [22, 118, 214]
  const rows = [62, 113]
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(140, 26, `{{title}}`, 'textColor', 12) +
    rows.map((cy, row) =>
      cells.map((lampX, col) => {
        const n = row * cells.length + col + 1
        return lamp(lampX, cy, 10, `lit${n}`, `lightColor${n}`, 2) +
          label(lampX + 42, cy + 4, `{{name${n}}}`, 'textColor', 10)
      }).join('')
    ).join('')
}

/** 闪烁指示：外圈 + 内芯，右上两道短射线表示「在闪」。 */
function flashLight() {
  const width = 88
  const height = 88
  return `<circle cx="44" cy="38" r="26" fill="none" ${paint('stroke', "lit ? lightColor : '#d5d8de'")} stroke-width="2"/>` +
    lamp(44, 38, 17, 'lit', 'lightColor', 2) +
    path('M 66 12 L 72 6 M 74 22 L 82 20', 'none', "lit ? lightColor : '#d5d8de'", 2) +
    label(44, 80, `{{label}}`, 'mutedColor', 10)
}

/** 状态胶囊：实底胶囊 + 白点 + 白字，用于表格行内的状态标签。 */
function statePill() {
  const width = 120
  const height = 28
  return rect(1, 1, width - 2, height - 2, 'lightColor', 13) +
    `<circle cx="20" cy="14" r="4" ${paint('fill', '#ffffff')}/>` +
    label(70, 19, `{{label}}`, '#ffffff', 11)
}

/** 阀位指示：开/关两盏灯，当前阀位那盏亮，另一盏保持灰。 */
function valveLight() {
  const width = 132
  const height = 96
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    label(66, 22, `{{title}}`, 'mutedColor', 10) +
    lamp(36, 52, 13, 'open', 'okColor', 2) +
    lamp(96, 52, 13, 'open ? false : true', 'stopColor', 2) +
    label(36, 82, `{{openText}}`, 'textColor', 11) +
    label(96, 82, `{{closeText}}`, 'textColor', 11)
}

/** 运行停止牌：深色铭牌上两行「灯 + 状态」，当前状态那行亮。 */
function runStopPlaque() {
  const width = 168
  const height = 64
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    lamp(24, 22, 8, 'running', 'okColor', 2) +
    label(96, 26, `{{onText}}`, "running ? okColor : mutedColor", 11) +
    lamp(24, 44, 8, 'running ? false : true', 'stopColor', 2) +
    label(96, 48, `{{offText}}`, "running ? mutedColor : stopColor", 11)
}

/** 声光报警器：喇叭 + 声波弧 + 报警色，替代「只有一盏灯」的告警位。 */
function buzzerLight() {
  const width = 96
  const height = 96
  return lamp(42, 38, 22, 'lit', 'stopColor', 2) +
    path('M 33 38 L 44 30 V 46 Z', "lit ? '#ffffff' : '#c8c9cc'", 'none', 0) +
    path('M 70 30 A 12 12 0 0 1 70 46', 'none', "lit ? stopColor : '#d5d8de'", 2) +
    path('M 76 24 A 20 20 0 0 1 76 52', 'none', "lit ? stopColor : '#d5d8de'", 2) +
    label(48, 84, `{{label}}`, 'textColor', 11)
}

/** 光带指示：十格分段光带，前 level 格点亮，按绿/黄/红分区着色。 */
function stripLight() {
  const height = 28
  const zone = (n) => (n <= 5 ? 'okColor' : n <= 8 ? 'warnColor' : 'stopColor')
  return Array.from({ length: 10 }, (_, index) => {
    const n = index + 1
    const x = 16 + index * 23
    return `<rect x="${x}" y="8" width="20" height="12" rx="2" ${paint('fill', `level >= ${n} ? ${zone(n)} : '#eceef2'`)}/>`
  }).join('')
}

/** 状态矩阵：五行四列共 20 个点位，前 level 个点亮，其余留灰。 */
function lightMatrix() {
  const width = 268
  const height = 150
  const cols = [34, 84, 134, 184, 234]
  const rows = [56, 82, 108, 134]
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(134, 28, `{{title}}`, 'textColor', 12) +
    rows.map((y, row) =>
      cols.map((x, col) => {
        const n = row * cols.length + col + 1
        return `<circle cx="${x}" cy="${y}" r="7" ${paint('fill', `level >= ${n} ? lightColor : '#eceef2'`)} ${paint('stroke', `level >= ${n} ? lightColor : '#d5d8de'`)} stroke-width="1.2"/>`
      }).join('')
    ).join('')
}

/** 圆点状态：一行「圆点 + 名称 + 读数」，用于列表里的状态列。
 *  宽度按最长读数留够：`0.72 MPa` 这类 8 字符读数居中在 x=120 时右边界 142，
 *  离 150 的画布边还有 8px，不会压到名称列。 */
function dotStatus() {
  const width = 150
  const height = 24
  return `<circle cx="12" cy="12" r="5" ${paint('fill', "lit ? lightColor : '#c8c9cc'")}/>` +
    label(64, 16, `{{label}}`, 'textColor', 10) +
    label(120, 16, `{{valueText}}`, 'mutedColor', 10)
}

/** 环形指示灯：圆环 + 环心文字，比实心灯更容易看出「是哪一路」。 */
function ringLight() {
  return `<circle cx="48" cy="40" r="26" ${paint('fill', "lit ? lightColor : '#eef0f3'")} ${paint('stroke', "lit ? lightColor : '#c8c9cc'")} stroke-width="2"/>` +
    `<circle cx="48" cy="40" r="19" ${paint('fill', 'background')}/>` +
    label(48, 44, `{{centerText}}`, "lit ? lightColor : mutedColor", 10) +
    label(48, 84, `{{label}}`, 'textColor', 11)
}

/** 双色指示灯：左「开」右「关」两盏互斥，当前状态那盏亮，另一盏保持灰。 */
function dualLight() {
  const width = 148
  const height = 64
  return lamp(34, 26, 14, 'open', 'okColor', 2) +
    lamp(114, 26, 14, 'open ? false : true', 'stopColor', 2) +
    label(34, 56, `{{onText}}`, "open ? okColor : mutedColor", 10) +
    label(114, 56, `{{offText}}`, "open ? mutedColor : stopColor", 10) +
    line(74, 12, 74, 40, 'borderColor', 1)
}

/** 三灯横排：一路运行 / 一路备用 / 一路检修，各带自己的说明与颜色。 */
function trioLight() {
  const width = 168
  const height = 44
  const items = [[30, 'lit1', 'lightColor1', 'cap1'], [84, 'lit2', 'lightColor2', 'cap2'], [138, 'lit3', 'lightColor3', 'cap3']]
  // 说明文字跟着灯态走主/辅色：点亮那一路要能读，灭的那一路退回辅助色。
  return items.map(([cx, lit, lightColor, cap]) =>
    lamp(cx, 18, 11, lit, lightColor, 2) + label(cx, 40, `{{${cap}}}`, `${lit} ? textColor : mutedColor`, 9)
  ).join('')
}

/** 状态标签：描边小胶囊 + 左侧圆点，适合塞进表格行内或标题右侧。 */
function tagLight() {
  const width = 104
  const height = 26
  return rect(1, 1, width - 2, height - 2, 'background', 13, "lit ? lightColor : borderColor", 1) +
    `<circle cx="16" cy="13" r="4" ${paint('fill', "lit ? lightColor : '#c8c9cc'")}/>` +
    label(62, 17, `{{label}}`, "lit ? lightColor : mutedColor", 10)
}

/** 计数灯牌：灯珠右上角挂一个计数角标，用来表示「这一路有几条待处理」。 */
function countLight() {
  const width = 76
  const height = 76
  return lamp(34, 32, 20, 'lit', 'lightColor', 3) +
    `<circle cx="60" cy="15" r="11" ${paint('fill', "lit ? '#e74c3c' : '#c8c9cc'")}/>` +
    label(60, 19, `{{Max(0, Min(99, Round(count)))}}`, '#ffffff', 9) +
    label(38, 66, `{{label}}`, 'textColor', 10)
}

/** 门磁状态：门框 + 门扇 + 把手 + 右上角状态灯。
 *  门扇关着时铺满门框并用灯色实心，打开时收成窄条 —— 宽度差就是「开/关」的可读差异。 */
function doorLight() {
  const width = 88
  const height = 88
  // 门扇右缘与把手位置在建模板时算好：把手必须跟着门扇边缘走，不能写死一个 x。
  const leafWidth = 40
  const handleX = 22 + leafWidth - 6
  return rect(20, 12, 44, 56, 'none', 3, 'mutedColor', 1.6) +
    `<rect x="22" y="14" :width="open ? 14 : ${leafWidth}" height="52" rx="2" ${paint('fill', "open ? '#f5f7fa' : lightColor")} ${paint('stroke', "open ? borderColor : lightColor")} stroke-width="1.2"/>` +
    `<circle :cx="open ? 30 : ${handleX}" cy="40" r="2.2" ${paint('fill', "open ? mutedColor : '#ffffff'")}/>` +
    lamp(72, 22, 8, 'open', 'lightColor', 2) +
    label(44, 82, `{{label}}`, 'textColor', 10)
}

/** 信号强度：四根递增的柱子，`level` 决定点亮几根。 */
function signalLight() {
  const width = 92
  const height = 68
  const bars = [[20, 8], [36, 14], [52, 20], [68, 26]]
  // 档位先取整再夹到 0…4：越界时保持「全灭 / 满格」两端，不出现第五根或负数格。
  const level = 'Max(0, Min(4, Round(level)))'
  return bars.map(([x, h], index) => {
    const n = index + 1
    return `<rect x="${x}" y="${44 - h}" width="12" height="${h}" rx="2" ${paint('fill', `(${level}) >= ${n} ? lightColor : '#eceef2'`)}/>`
  }).join('') +
    label(46, 62, `{{label}}`, 'mutedColor', 10)
}

/** 电量指示：电池壳 + 四格电量 + 百分比文字，按 percent 点亮格数。 */
function batteryLight() {
  const width = 132
  const height = 48
  const cells = [16, 40, 64, 88]
  const percent = 'Max(0, Min(100, Round(percent)))'
  // 极柱贴在壳右缘（壳 10→106），不留缝；百分比文字与壳中心 58 对齐。
  return rect(10, 14, 96, 20, 'background', 4, 'borderColor', 1.4) +
    rect(106, 20, 6, 8, 'borderColor', 2) +
    cells.map((x, index) => {
      const threshold = (index + 1) * 25
      // 四格分别对应 25 / 50 / 75 / 100：低电量只亮左边几格。
      return `<rect x="${x}" y="18" width="20" height="12" rx="2" ${paint('fill', `(${percent}) >= ${threshold} ? lightColor : '#eceef2'`)}/>`
    }).join('') +
    label(58, 44, `{{Max(0, Min(100, Round(percent)))}}%`, 'mutedColor', 9)
}

/** 步骤点灯：五枚圆点 + 连接线，`step` 及之前点亮，圆点内写序号。 */
function stepsLight() {
  const width = 208
  const height = 40
  const dots = [24, 64, 104, 144, 184]
  // 步骤先取整再夹到 1…5：越界时至少点亮第一步，不会整条全灭。
  const step = 'Max(1, Min(5, Round(step)))'
  return dots.map((cx, index) => {
    const n = index + 1
    const lit = `(${step}) >= ${n}`
    return (index < dots.length - 1
      ? line(cx + 10, 16, cx + 30, 16, `${lit} ? lightColor : '#e4e7ed'`, 2)
      : '') +
      `<circle cx="${cx}" cy="16" r="9" ${paint('fill', `${lit} ? lightColor : '#eceef2'`)}/>` +
      label(cx, 20, `${n}`, `${lit} ? '#ffffff' : mutedColor`, 9)
  }).join('')
}

/** 状态图例：四组「圆点 + 名称」，统一解释图上四种颜色的含义。 */
function legendLight() {
  const width = 268
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'background', 6, 'borderColor', 1) +
    [[12, 34, 1], [78, 100, 2], [144, 166, 3], [210, 232, 4]].map(([cx, tx, n]) =>
      `<circle cx="${cx}" cy="16" r="5" ${paint('fill', `legend${n}`)}/>` +
      label(tx, 20, `{{item${n}}}`, 'textColor', 10)
    ).join('')
}

/** 风机运行灯：三片扇叶 + 轴心 + 左下角状态灯，`running` 同时控制扇叶与灯。 */
function fanLight() {
  const width = 92
  const height = 92
  const cx = 46
  const cy = 36
  // 扇叶顶点在建模板时算好：表达式白名单没有 cos/sin，模板里只留运行/停机的颜色差。
  const blades = [0, 120, 240].map((start) => {
    const radian = (start * Math.PI) / 180
    const [x1, y1] = [n1(cx + 30 * Math.cos(radian - 0.28)), n1(cy + 30 * Math.sin(radian - 0.28))]
    const [x2, y2] = [n1(cx + 30 * Math.cos(radian + 0.28)), n1(cy + 30 * Math.sin(radian + 0.28))]
    return `M ${cx} ${cy} L ${x1} ${y1} A 30 30 0 0 1 ${x2} ${y2} Z`
  })
  return blades.map(d => `<path d="${d}" ${paint('fill', "running ? lightColor : '#e3e6ea'")} ${paint('stroke', "running ? lightColor : '#d5d8de'")} stroke-width="1"/>`).join('') +
    `<circle cx="${cx}" cy="${cy}" r="6" ${paint('fill', 'background')} ${paint('stroke', "running ? lightColor : '#c8c9cc'")} stroke-width="2"/>` +
    lamp(20, 74, 8, 'running', 'lightColor', 2) +
    label(54, 78, `{{label}}`, 'textColor', 10)
}

/** 区域状态卡：标题 + 三行「圆点 + 区域名 + 状态文字」，一屏看完三个区段。 */
function zoneLight() {
  const width = 240
  const height = 104
  const rows = [[46, 1], [70, 2], [94, 3]]
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(120, 24, `{{title}}`, 'textColor', 11) +
    line(12, 32, width - 12, 32, 'borderColor', 1) +
    rows.map(([y, n]) =>
      `<circle cx="18" cy="${y - 4}" r="5" ${paint('fill', `lit${n} ? lightColor : '#c8c9cc'`)}/>` +
      label(64, y, `{{zone${n}}}`, 'textColor', 10) +
      label(196, y, `{{state${n}}}`, `lit${n} ? lightColor : mutedColor`, 10)
    ).join('')
}

const roundProperties = [...common, boolean('lit', '是否点亮', true), color('lightColor', '灯光颜色', '#18a058'), text('label', '说明文字', '运行')]
const squareProperties = [...common, boolean('lit', '是否点亮', true), color('lightColor', '灯光颜色', '#18a058'), text('label', '说明文字', '合闸')]
const labeledProperties = [...common, boolean('lit', '是否点亮', true), color('lightColor', '灯光颜色', '#18a058'), text('label', '说明文字', '远程允许')]
const towerProperties = [
  ...common,
  boolean('red', '红灯', false),
  boolean('amber', '黄灯', false),
  boolean('green', '绿灯', true),
  color('stopColor', '红灯颜色', '#e74c3c'),
  color('warnColor', '黄灯颜色', '#e6a23c'),
  color('okColor', '绿灯颜色', '#18a058')
]
const miniTowerProperties = [...towerProperties]
const panelProperties = [
  ...common,
  text('title', '标题', '回路状态'),
  text('name1', '名称一', '1# 泵'),
  text('name2', '名称二', '2# 泵'),
  text('name3', '名称三', '3# 泵'),
  text('name4', '名称四', '风机'),
  text('name5', '名称五', '搅拌'),
  text('name6', '名称六', '加药'),
  boolean('lit1', '点亮一', true),
  boolean('lit2', '点亮二', false),
  boolean('lit3', '点亮三', true),
  boolean('lit4', '点亮四', true),
  boolean('lit5', '点亮五', false),
  boolean('lit6', '点亮六', true),
  color('lightColor1', '颜色一', '#18a058'),
  color('lightColor2', '颜色二', '#909399'),
  color('lightColor3', '颜色三', '#18a058'),
  color('lightColor4', '颜色四', '#e6a23c'),
  color('lightColor5', '颜色五', '#909399'),
  color('lightColor6', '颜色六', '#18a058')
]
const flashProperties = [...common, boolean('lit', '是否点亮', true), color('lightColor', '灯光颜色', '#e6a23c'), text('label', '说明文字', '闪烁报警')]
const pillProperties = [...common, color('lightColor', '胶囊颜色', '#18a058'), text('label', '状态文字', '在线')]
const valveProperties = [
  ...common,
  boolean('open', '是否开启', true),
  text('title', '标题', '阀门位置'),
  text('openText', '开启文字', '开'),
  text('closeText', '关闭文字', '关'),
  color('okColor', '开启颜色', '#18a058'),
  color('stopColor', '关闭颜色', '#e74c3c')
]
const plaqueProperties = [
  ...common,
  boolean('running', '是否运行', true),
  text('onText', '运行文字', '运行中'),
  text('offText', '停止文字', '已停止'),
  color('okColor', '运行颜色', '#18a058'),
  color('stopColor', '停止颜色', '#e74c3c')
]
const buzzerProperties = [...common, boolean('lit', '是否报警', true), color('stopColor', '报警颜色', '#e74c3c'), text('label', '说明文字', '声光报警')]
const stripProperties = [...common, number('level', '点亮格数', 6), color('okColor', '正常色', '#18a058'), color('warnColor', '预警色', '#e6a23c'), color('stopColor', '报警色', '#e74c3c')]
const matrixProperties = [...common, text('title', '标题', '点位状态'), number('level', '点亮点数', 13), color('lightColor', '点位颜色', '#18a058')]
const ringProperties = [
  ...common,
  boolean('lit', '是否点亮', true),
  color('lightColor', '灯光颜色', '#18a058'),
  text('centerText', '环心文字', '运行'),
  text('label', '说明文字', '主泵')
]
const dualProperties = [
  ...common,
  boolean('open', '是否开启', true),
  text('onText', '开启文字', '开'),
  text('offText', '关闭文字', '关'),
  color('okColor', '开启颜色', '#18a058'),
  color('stopColor', '关闭颜色', '#e74c3c')
]
const trioProperties = [
  ...common,
  boolean('lit1', '点亮一', true),
  boolean('lit2', '点亮二', false),
  boolean('lit3', '点亮三', false),
  color('lightColor1', '颜色一', '#18a058'),
  color('lightColor2', '颜色二', '#e6a23c'),
  color('lightColor3', '颜色三', '#909399'),
  text('cap1', '说明一', '运行'),
  text('cap2', '说明二', '备用'),
  text('cap3', '说明三', '检修')
]
const tagProperties = [...common, boolean('lit', '是否点亮', true), color('lightColor', '标签颜色', '#18a058'), text('label', '标签文字', '远程')]
const countProperties = [
  ...common,
  boolean('lit', '是否点亮', true),
  color('lightColor', '灯光颜色', '#e6a23c'),
  number('count', '角标数字', 3),
  text('label', '说明文字', '待确认')
]
const doorProperties = [...common, boolean('open', '是否开启', true), color('lightColor', '关闭时门色', '#2f7cf6'), text('label', '说明文字', '出入口')]
const signalProperties = [...common, number('level', '信号档位 0-4', 3), color('lightColor', '点亮颜色', '#18a058'), text('label', '说明文字', '信号')]
const batteryProperties = [...common, number('percent', '电量百分比', 75), color('lightColor', '点亮颜色', '#18a058'), text('label', '说明文字', '电量')]
const stepsProperties = [...common, number('step', '当前步骤 1-5', 3), color('lightColor', '点亮颜色', '#2f7cf6')]
const legendProperties = [
  ...common,
  text('item1', '图例一', '运行'),
  text('item2', '图例二', '停机'),
  text('item3', '图例三', '检修'),
  text('item4', '图例四', '报警'),
  color('legend1', '图例色一', '#18a058'),
  color('legend2', '图例色二', '#909399'),
  color('legend3', '图例色三', '#e6a23c'),
  color('legend4', '图例色四', '#e74c3c')
]
const fanProperties = [...common, boolean('running', '是否运行', true), color('lightColor', '运行颜色', '#2f7cf6'), text('label', '说明文字', '风机')]
const zoneProperties = [
  ...common,
  text('title', '标题', '区域状态'),
  text('zone1', '区域一', '进水'),
  text('zone2', '区域二', '加药'),
  text('zone3', '区域三', '出水'),
  text('state1', '状态一', '运行'),
  text('state2', '状态二', '运行'),
  text('state3', '状态三', '停机'),
  boolean('lit1', '点亮一', true),
  boolean('lit2', '点亮二', true),
  boolean('lit3', '点亮三', false),
  color('lightColor', '点亮颜色', '#18a058')
]
const dotProperties = [...common, boolean('lit', '是否点亮', true), color('lightColor', '圆点颜色', '#18a058'), text('label', '名称', '出口压力'), text('valueText', '读数', '0.72 MPa')]

const light = (id, name, width, height, source, properties) =>
  createSymbol({ category: '指示灯', id, name, width, height, source, properties })

export const INDICATOR_WIDGET_CODES = {
  round: 'light-round',
  square: 'light-square',
  labeled: 'light-labeled',
  tower: 'light-tower',
  miniTower: 'light-tower-mini',
  panel: 'light-panel',
  flash: 'light-flash',
  pill: 'light-pill',
  valve: 'light-valve',
  plaque: 'light-run-stop',
  buzzer: 'light-buzzer',
  strip: 'light-strip',
  matrix: 'light-matrix',
  dot: 'light-dot',
  ring: 'light-ring',
  dual: 'light-dual',
  trio: 'light-trio',
  tag: 'light-tag',
  count: 'light-count',
  door: 'light-door',
  signal: 'light-signal',
  battery: 'light-battery',
  steps: 'light-steps',
  legend: 'light-legend',
  fan: 'light-fan',
  zone: 'light-zone'
}

export const INDICATOR_WIDGETS_PLUGIN = {
  id: 'indicator-widgets',
  symbols: [
    light(INDICATOR_WIDGET_CODES.round, '圆形指示灯', 72, 72, roundLight(), roundProperties),
    light(INDICATOR_WIDGET_CODES.square, '方形指示灯', 72, 72, squareLight(), squareProperties),
    light(INDICATOR_WIDGET_CODES.labeled, '带标签指示灯', 132, 48, labeledLight(), labeledProperties),
    light(INDICATOR_WIDGET_CODES.tower, '三色塔灯', 80, 180, towerLight(), towerProperties),
    light(INDICATOR_WIDGET_CODES.miniTower, '迷你塔灯', 52, 130, miniTower(), miniTowerProperties),
    light(INDICATOR_WIDGET_CODES.panel, '指示灯面板', 280, 140, lightPanel(), panelProperties),
    light(INDICATOR_WIDGET_CODES.flash, '闪烁指示', 88, 88, flashLight(), flashProperties),
    light(INDICATOR_WIDGET_CODES.pill, '状态胶囊', 120, 28, statePill(), pillProperties),
    light(INDICATOR_WIDGET_CODES.valve, '阀位指示', 132, 96, valveLight(), valveProperties),
    light(INDICATOR_WIDGET_CODES.plaque, '运行停止牌', 168, 64, runStopPlaque(), plaqueProperties),
    light(INDICATOR_WIDGET_CODES.buzzer, '声光报警器', 96, 96, buzzerLight(), buzzerProperties),
    light(INDICATOR_WIDGET_CODES.strip, '光带指示', 260, 28, stripLight(), stripProperties),
    light(INDICATOR_WIDGET_CODES.matrix, '状态矩阵', 268, 150, lightMatrix(), matrixProperties),
    light(INDICATOR_WIDGET_CODES.dot, '圆点状态', 150, 24, dotStatus(), dotProperties),
    light(INDICATOR_WIDGET_CODES.ring, '环形指示灯', 96, 96, ringLight(), ringProperties),
    light(INDICATOR_WIDGET_CODES.dual, '双色指示灯', 148, 64, dualLight(), dualProperties),
    light(INDICATOR_WIDGET_CODES.trio, '三灯横排', 168, 44, trioLight(), trioProperties),
    light(INDICATOR_WIDGET_CODES.tag, '状态标签', 104, 26, tagLight(), tagProperties),
    light(INDICATOR_WIDGET_CODES.count, '计数灯牌', 76, 76, countLight(), countProperties),
    light(INDICATOR_WIDGET_CODES.door, '门磁状态', 88, 88, doorLight(), doorProperties),
    light(INDICATOR_WIDGET_CODES.signal, '信号强度', 92, 68, signalLight(), signalProperties),
    light(INDICATOR_WIDGET_CODES.battery, '电量指示', 132, 48, batteryLight(), batteryProperties),
    light(INDICATOR_WIDGET_CODES.steps, '步骤点灯', 208, 40, stepsLight(), stepsProperties),
    light(INDICATOR_WIDGET_CODES.legend, '状态图例', 268, 32, legendLight(), legendProperties),
    light(INDICATOR_WIDGET_CODES.fan, '风机运行灯', 92, 92, fanLight(), fanProperties),
    light(INDICATOR_WIDGET_CODES.zone, '区域状态卡', 240, 104, zoneLight(), zoneProperties)
  ]
}
