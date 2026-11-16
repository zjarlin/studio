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
  ringWedgePath,
  text
} from '../widget-kit.mjs'

// 开关与旋钮图元族：拨动、方形、文字拨动、跷板、滑块、双联、旋钮、刻度旋钮、
// 转换开关、钥匙开关、拨码开关、带灯开关、限位开关与竖向滑块；
// 另有小型拨钮、三联开关、四档旋钮、带标签旋钮、急停按钮、按钮开关、脚踏开关、
// 隔离开关、摇杆、百分比拨盘、横向跷板、横条带灯开关、八位拨码与档位滑块。
// 全部是纯模板几何：通断、档位与开度只由布尔/序号/数值参数决定，
// 点击、拖动与下发命令交给画布 eventBindings 或宿主组件。
//
// 极坐标（polar / arcPath）来自共享工具包：
// 模板表达式里没有 cos/sin，角度相关坐标只能在建模板时算成常量。

/**
 * 多档指针：每一档生成一根 `v-if` 线段，模板只保留命中档位的那一根。
 * 不让指针跟着 `position` 做算术——三角函数不在表达式白名单里。
 */
const knobPointer = (cx, cy, radius, stops, stroke = 'accentColor', width = 3, guard = (n) => `position === ${n}`) =>
  stops
    .map((degree, index) => {
      const [x, y] = polar(cx, cy, radius, degree)
      return `<line v-if="${guard(index + 1)}" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" ${paint('stroke', stroke)} stroke-width="${width}"/>`
    })
    .join('')

/** 刻度线：同一组角度从内圈到外圈，作为旋钮的视觉刻度。 */
const knobTicks = (cx, cy, inner, outer, stops, stroke = 'borderColor') =>
  stops
    .map((degree) => {
      const [x1, y1] = polar(cx, cy, inner, degree)
      const [x2, y2] = polar(cx, cy, outer, degree)
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${paint('stroke', stroke)} stroke-width="2"/>`
    })
    .join('')

/** 九档角度：-120°（最小）到 +120°（最大），每档 30°。 */
const NINE_STOPS = [-120, -90, -60, -30, 0, 30, 60, 90, 120]

/** 胶囊拨动开关：面板上最常见的「标签 + 胶囊 + 圆钮」。 */
function pillSwitch() {
  const width = 156
  const height = 40
  return label(40, 25, `{{label}}`, 'textColor', 11) +
    rect(76, 8, 72, 24, "on ? accentColor : '#dcdfe6'", 12) +
    `<circle :cx="on ? 132 : 92" cy="20" r="9" fill="#ffffff"/>`
}

/** 方形拨动：轨道换成小圆角矩形，适合密排的仪表盘。 */
function squareSwitch() {
  const width = 132
  const height = 40
  return label(34, 25, `{{label}}`, 'textColor', 11) +
    rect(70, 9, 52, 22, "on ? accentColor : '#dcdfe6'", 5) +
    `<rect :x="on ? 102 : 74" y="12" width="18" height="16" rx="3" fill="#ffffff"/>`
}

/** 文字拨动：左右各一个「关 / 开」标签，当前一侧变深，另一侧变浅。 */
function textSwitch() {
  const width = 168
  const height = 40
  return label(24, 25, `{{offText}}`, 'on ? mutedColor : textColor', 10) +
    rect(56, 8, 64, 24, "on ? accentColor : '#dcdfe6'", 12) +
    `<circle :cx="on ? 104 : 72" cy="20" r="9" fill="#ffffff"/>` +
    label(146, 25, `{{onText}}`, 'on ? textColor : mutedColor', 10)
}

/** 跷板开关：竖向壳体，按下的那一半显示白色面板。 */
function rockerSwitch() {
  const width = 68
  const height = 86
  return rect(12, 4, 44, 58, "on ? accentColor : '#dcdfe6'", 8, "on ? accentColor : '#c8c9cc'", 1) +
    `<rect v-if="on" x="15" y="7" width="38" height="26" rx="6" fill="#ffffff"/>` +
    `<rect v-if="!on" x="15" y="33" width="38" height="26" rx="6" fill="#ffffff"/>` +
    label(34, 78, `{{on ? onText : offText}}`, 'textColor', 10)
}

/** 滑块开关：轨道 + 已填充段 + 圆形把手，把手位置由 `percent` 决定。 */
function slideSwitch() {
  const width = 200
  const height = 44
  const travel = 'Max(0, Min(100, percent)) * 0.84'
  return label(34, 26, `{{label}}`, 'textColor', 10) +
    rect(70, 20, 84, 6, '#dcdfe6', 3) +
    `<rect x="70" y="20" height="6" rx="3" ${paint('fill', 'accentColor')} :width="${travel}"/>` +
    `<circle :cx="70 + ${travel}" cy="23" r="8" fill="#ffffff" ${paint('stroke', 'accentColor')} stroke-width="2"/>` +
    label(178, 27, `{{percentText}}`, 'mutedColor', 10)
}

/** 双联开关：两路独立通断，各自带名称与轨道。 */
function pairSwitch() {
  const width = 200
  const height = 64
  const row = (cy, n, on) =>
    label(40, cy + 4, `{{name${n}}}`, 'textColor', 10) +
    rect(78, cy - 11, 56, 22, `${on} ? accentColor : '#dcdfe6'`, 11) +
    `<circle :cx="${on} ? 126 : 86" cy="${cy}" r="8" fill="#ffffff"/>`
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    row(20, 1, 'on1') +
    row(46, 2, 'on2')
}

/** 旋钮：九档指针 + 外圈刻度，适合「手动 / 自动 / 就地」这类连续选位。 */
function knobBasic() {
  const width = 120
  const height = 124
  const cx = 60
  const cy = 54
  return `<circle cx="${cx}" cy="${cy}" r="32" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    knobTicks(cx, cy, 34, 40, NINE_STOPS) +
    knobPointer(cx, cy, 24, NINE_STOPS) +
    `<circle cx="${cx}" cy="${cy}" r="4" ${paint('fill', 'textColor')}/>` +
    label(60, 106, `{{label}}`, 'mutedColor', 11)
}

/** 刻度旋钮：外圈带弧形刻度与档位数字，底部显示当前档位文字。 */
function knobScale() {
  const width = 150
  const height = 156
  const cx = 75
  const cy = 72
  const numbers = NINE_STOPS
    .map((degree, index) => {
      const [x, y] = polar(cx, cy, 58, degree)
      return label(x, y + 3, `${index + 1}`, 'mutedColor', 9)
    })
    .join('')
  return `<circle cx="${cx}" cy="${cy}" r="42" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    path(arcPath(cx, cy, 50, -120, 120), 'none', 'borderColor', 2) +
    knobTicks(cx, cy, 44, 48, NINE_STOPS) +
    numbers +
    knobPointer(cx, cy, 34, NINE_STOPS) +
    `<circle cx="${cx}" cy="${cy}" r="5" ${paint('fill', 'textColor')}/>` +
    label(75, 146, `{{valueText}}`, 'textColor', 11)
}

/** 转换开关：三档手柄（左/中/右），下方写三档名称，当前档位文字变深。 */
function selectorSwitch() {
  const width = 176
  const height = 132
  const cx = 88
  const cy = 64
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(88, 24, `{{title}}`, 'textColor', 11) +
    `<circle cx="${cx}" cy="${cy}" r="28" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    knobPointer(cx, cy, 22, [-90, 0, 90]) +
    `<circle cx="${cx}" cy="${cy}" r="5" ${paint('fill', 'textColor')}/>` +
    label(30, 116, `{{leftText}}`, 'position === 1 ? textColor : mutedColor', 10) +
    label(88, 116, `{{midText}}`, 'position === 2 ? textColor : mutedColor', 10) +
    label(146, 116, `{{rightText}}`, 'position === 3 ? textColor : mutedColor', 10)
}

/** 钥匙开关：圆形锁芯 + 竖槽，槽色随通断变化。 */
function keySwitch() {
  const width = 96
  const height = 124
  return `<circle cx="48" cy="44" r="26" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    `<circle cx="48" cy="44" r="13" ${paint('fill', '#eef1f5')}/>` +
    rect(46, 24, 4, 20, "on ? accentColor : '#909399'", 2) +
    label(48, 90, `{{label}}`, 'textColor', 11) +
    label(48, 108, `{{on ? onText : offText}}`, 'on ? okColor : mutedColor', 10)
}

/** 拨码开关：四位二进制，`bits` 的第 n 位决定第 n 位拨柄在上还是在下。 */
function dipSwitch() {
  const width = 152
  const height = 66
  const centers = [28, 64, 100, 136]
  return centers
    .map((cx, index) => {
      const weight = 2 ** index
      const up = `Int(bits / ${weight}) % 2 === 1`
      return rect(cx - 10, 10, 20, 34, 'background', 3, 'borderColor', 1) +
        `<rect x="${cx - 7}" :y="${up} ? 12 : 28" width="14" height="16" rx="3" ${paint('fill', `${up} ? accentColor : '#c0c4cc'`)}/>` +
        label(cx, 58, `${index + 1}`, 'mutedColor', 9)
    })
    .join('')
}

/** 带灯开关：按钮外圈带指示灯环，通断同时改变灯环与按钮底色。 */
function illuminatedSwitch() {
  const width = 96
  const height = 96
  return `<circle cx="48" cy="38" r="27" fill="none" ${paint('stroke', "on ? accentColor : '#d5d8de'")} stroke-width="4"/>` +
    `<circle cx="48" cy="38" r="20" ${paint('fill', "on ? accentColor : '#f2f4f7'")} ${paint('stroke', 'borderColor')} stroke-width="1"/>` +
    label(48, 42, `{{label}}`, "on ? '#ffffff' : textColor", 10) +
    label(48, 82, `{{on ? onText : offText}}`, "on ? okColor : mutedColor", 10)
}

/** 限位开关：壳体 + 摆杆 + 滚轮，触发时摆杆倒下、滚轮变强调色。 */
function limitSwitch() {
  const width = 132
  const height = 92
  return rect(10, 12, 50, 36, 'background', 4, 'borderColor', 1) +
    `<line v-if="!on" x1="60" y1="28" x2="102" y2="16" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<line v-if="on" x1="60" y1="28" x2="102" y2="36" ${paint('stroke', 'okColor')} stroke-width="3"/>` +
    `<circle v-if="!on" cx="105" cy="15" r="5" ${paint('fill', 'textColor')}/>` +
    `<circle v-if="on" cx="105" cy="37" r="5" ${paint('fill', 'okColor')}/>` +
    label(66, 68, `{{label}}`, 'textColor', 10) +
    label(66, 84, `{{on ? onText : offText}}`, "on ? okColor : mutedColor", 9)
}

/** 竖向滑块：窄边栏里的连续开度，轨道在上、说明在下。 */
function verticalSlider() {
  const width = 56
  const height = 164
  const travel = 'Max(0, Min(100, percent)) * 1.1'
  return rect(24, 10, 8, 110, '#dcdfe6', 4) +
    `<rect x="24" :y="120 - ${travel}" width="8" :height="${travel}" rx="4" ${paint('fill', 'accentColor')}/>` +
    `<circle cx="28" :cy="120 - ${travel}" r="8" fill="#ffffff" ${paint('stroke', 'accentColor')} stroke-width="2"/>` +
    label(28, 142, `{{label}}`, 'textColor', 10) +
    label(28, 156, `{{percentText}}`, 'mutedColor', 9)
}

/** 位置会随状态变化的文字：静态 y 不参与求值，必须写成 :y 绑定。 */
const dynLabel = (x, yExpr, content, fill = 'textColor', size = 10) =>
  `<text x="${x}" :y="${yExpr}" font-size="${size}" ${paint('fill', fill)}>${content}</text>`

/** 小型拨钮：一行「短标签 + 小胶囊」，给密排的信号列表用。 */
function miniToggle() {
  const width = 96
  const height = 44
  return label(28, 27, `{{label}}`, 'textColor', 10) +
    rect(52, 12, 32, 20, "on ? accentColor : '#dcdfe6'", 10) +
    `<circle :cx="on ? 74 : 62" cy="22" r="7" fill="#ffffff"/>`
}

/** 三联开关：三路各有自己的名称与轨道，一排放进设备小卡。 */
function tripleSwitch() {
  const width = 260
  const height = 64
  const cols = [[46, 1], [130, 2], [214, 3]]
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    cols.map(([cx, n]) =>
      label(cx, 24, `{{name${n}}}`, 'textColor', 10) +
      rect(cx - 26, 34, 52, 18, `on${n} ? accentColor : '#dcdfe6'`, 9) +
      `<circle :cx="on${n} ? ${cx + 16} : ${cx - 16}" cy="43" r="7" fill="#ffffff"/>`
    ).join('')
}

/** 四档旋钮：四根指针各占一根 v-if 线，档位文字在下方。 */
function rotaryFour() {
  const cx = 66
  const cy = 52
  // 四档铺在 180° 内（-90/-30/30/90）：相邻档位夹角 60°，指针不会叠在一起。
  const stops = [-90, -30, 30, 90]
  // 档位先取整再夹到 1…4：越界值也一定落在首档或末档，不会出现「一根指针都没有」。
  const pos = 'Max(1, Min(4, Round(position)))'
  return `<circle cx="${cx}" cy="${cy}" r="30" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    knobTicks(cx, cy, 32, 38, stops) +
    knobPointer(cx, cy, 24, stops, 'accentColor', 3, (n) => `(${pos}) === ${n}`) +
    `<circle cx="${cx}" cy="${cy}" r="4" ${paint('fill', 'textColor')}/>` +
    label(66, 112, `{{label}}`, 'mutedColor', 10) +
    label(66, 130, `{{valueText}}`, 'textColor', 11)
}

/** 带标签旋钮：外圈弧 + 三个方向标签，转到的那个标签变深。 */
function rotaryLabeled() {
  const cx = 84
  const cy = 84
  // 三档先夹取：左 / 中 / 右三个标签的高亮与指针共用同一个判定。
  const pos = 'Max(1, Min(3, Round(position)))'
  // 弧线只铺 ±80°：弧端点落在 y≈74，顶部标签基线下移到 20 也不压弧。
  return path(arcPath(cx, cy, 56, -80, 80), 'none', 'borderColor', 2) +
    knobTicks(cx, cy, 44, 50, [-90, 0, 90]) +
    `<circle cx="${cx}" cy="${cy}" r="36" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    knobPointer(cx, cy, 28, [-90, 0, 90], 'accentColor', 4, (n) => `(${pos}) === ${n}`) +
    `<circle cx="${cx}" cy="${cy}" r="6" ${paint('fill', 'textColor')}/>` +
    // 左右标签落在表盘外侧、顶部标签落在弧线上方，三者与刻度都不相交。
    label(22, 98, `{{leftText}}`, `(${pos}) === 1 ? textColor : mutedColor`, 10) +
    label(84, 20, `{{midText}}`, `(${pos}) === 2 ? textColor : mutedColor`, 10) +
    label(146, 98, `{{rightText}}`, `(${pos}) === 3 ? textColor : mutedColor`, 10) +
    label(84, 152, `{{title}}`, 'mutedColor', 10)
}

/** 急停按钮：底座 + 蘑菇头 + 白色十字，按下时蘑菇头下沉 3px。 */
function emergencyStop() {
  const width = 112
  const height = 128
  // 蘑菇头下沉靠 cy 的三元绑定；下沉后的底边（88）仍高于标签顶边（89），文字不会被头面盖住。
  return rect(30, 84, 52, 24, 'mutedColor', 4) +
    `<circle cx="56" :cy="pressed ? 54 : 51" r="34" ${paint('fill', "pressed ? '#a93226' : stopColor")}/>` +
    `<circle cx="56" :cy="pressed ? 54 : 51" r="26" ${paint('fill', "pressed ? '#c0392b' : '#e74c3c'")}/>` +
    // 白色十字用两根粗线拼：模板不支持 transform，不能旋转一个符号。
    `<line x1="56" :y1="pressed ? 42 : 39" x2="56" :y2="pressed ? 66 : 63" stroke="#ffffff" stroke-width="4"/>` +
    `<line x1="44" :y1="pressed ? 54 : 51" x2="68" :y2="pressed ? 54 : 51" stroke="#ffffff" stroke-width="4"/>` +
    // 标签写在底座的灰面上用白字；状态文字落在底座下面，两者不抢同一行。
    label(56, 99, `{{label}}`, '#ffffff', 10) +
    label(56, 122, `{{pressed ? onText : offText}}`, `pressed ? stopColor : mutedColor`, 9)
}

/** 按钮开关：圆形按钮 + 外圈，按下时内盘下沉 2px 并转为浅灰。 */
function pushButton() {
  return `<circle cx="48" cy="46" r="30" ${paint('fill', '#f2f4f7')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    `<circle cx="48" :cy="pressed ? 48 : 46" r="22" ${paint('fill', "pressed ? '#dcdfe6' : '#ffffff'")} ${paint('stroke', 'borderColor')} stroke-width="1.5"/>` +
    dynLabel(48, 'pressed ? 52 : 50', '{{label}}', 'textColor', 10) +
    label(48, 92, `{{pressed ? onText : offText}}`, 'pressed ? accentColor : mutedColor', 9)
}

/** 脚踏开关：踏板多边形，按下时前缘下沉 6px、填充换成强调色。 */
function pedalSwitch() {
  const width = 132
  const height = 112
  // 两组顶点都写成常量：顶点坐标由角度/几何算好，模板只做三元选择。
  const up = '18 34 114 46 114 60 18 60'
  const down = '18 46 114 52 114 66 18 66'
  return `<polygon :points="pressed ? '${down}' : '${up}'" ${paint('fill', "pressed ? accentColor : '#eef1f5'")} ${paint('stroke', 'borderColor')} stroke-width="1.5"/>` +
    rect(52, 66, 28, 14, 'mutedColor', 3) +
    `<circle cx="18" cy="46" r="4" ${paint('fill', "pressed ? accentColor : textColor")}/>` +
    label(78, 96, `{{label}}`, 'textColor', 10) +
    label(78, 108, `{{pressed ? onText : offText}}`, 'pressed ? accentColor : mutedColor', 9)
}

/** 隔离开关：底板 + 手柄，三档（合/停/分）手柄角度各一根 v-if 线。 */
function isolatorSwitch() {
  const width = 148
  const height = 134
  const cx = 74
  const cy = 62
  // 三档先夹取：手柄、文字高亮共用同一个判定，越界值稳定落在「合 / 分」两端。
  const pos = 'Max(1, Min(3, Round(position)))'
  // 三个端点在建模板时算成常量：-90°（左）、0°（上）、90°（右）。
  const [lx, ly] = polar(cx, cy, 40, -90)
  const [ux, uy] = polar(cx, cy, 40, 0)
  const [rx, ry] = polar(cx, cy, 40, 90)
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(74, 22, `{{title}}`, 'textColor', 11) +
    path(arcPath(cx, cy, 40, -90, 90), 'none', 'borderColor', 2) +
    `<line v-if="(${pos}) === 1" x1="${cx}" y1="${cy}" x2="${lx}" y2="${ly}" ${paint('stroke', 'accentColor')} stroke-width="5"/>` +
    `<line v-if="(${pos}) === 2" x1="${cx}" y1="${cy}" x2="${ux}" y2="${uy}" ${paint('stroke', 'accentColor')} stroke-width="5"/>` +
    `<line v-if="(${pos}) === 3" x1="${cx}" y1="${cy}" x2="${rx}" y2="${ry}" ${paint('stroke', 'accentColor')} stroke-width="5"/>` +
    `<circle cx="${cx}" cy="${cy}" r="16" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    `<circle cx="${cx}" cy="${cy}" r="5" ${paint('fill', 'textColor')}/>` +
    label(26, 122, `{{leftText}}`, `(${pos}) === 1 ? textColor : mutedColor`, 9) +
    label(74, 122, `{{midText}}`, `(${pos}) === 2 ? textColor : mutedColor`, 9) +
    label(122, 122, `{{rightText}}`, `(${pos}) === 3 ? textColor : mutedColor`, 9)
}

/** 摇杆：底座 + 四个方向刻线 + 摇杆头，方向由 `direction`（1 上 2 右 3 下 4 左 5 中）决定。 */
function joystick() {
  const cx = 66
  const cy = 62
  // 五个落点常量：中/上/右/下/左，偏差 22px，不靠表达式算角度。
  const at = [[5, 66, 62], [1, 66, 40], [2, 88, 62], [3, 66, 84], [4, 44, 62]]
  // 方向先取整再夹到 1…5：越界值回落到「居中」，永远有且只有一个摇杆头。
  const dir = 'Max(1, Min(5, Round(direction)))'
  const stick = at
    .map(([code, x, y]) =>
      `<line v-if="(${dir}) === ${code}" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" ${paint('stroke', 'mutedColor')} stroke-width="4"/>`)
    .join('')
  const head = at
    .map(([code, x, y]) =>
      `<circle v-if="(${dir}) === ${code}" cx="${x}" cy="${y}" r="13" ${paint('fill', 'accentColor')}/>` +
      `<circle v-if="(${dir}) === ${code}" cx="${x}" cy="${y}" r="5" ${paint('fill', '#ffffff')}/>`)
    .join('')
  return `<circle cx="${cx}" cy="${cy}" r="34" ${paint('fill', '#f2f4f7')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    // 四向刻度：底座外沿四个短刻线，指示可推方向。
    line(66, 20, 66, 30, 'borderColor', 2) +
    line(66, 94, 66, 104, 'borderColor', 2) +
    line(24, 62, 34, 62, 'borderColor', 2) +
    line(98, 62, 108, 62, 'borderColor', 2) +
    stick + head +
    label(66, 124, `{{label}}`, 'textColor', 10) +
    label(66, 136, `{{directionText}}`, 'mutedColor', 9)
}

/** 百分比拨盘：20 段圆环（每段 5%），点亮段数等于夹取后的百分比。 */
function percentDial() {
  const cx = 74
  const cy = 68
  // 20 段铺满 270°（-135° → +135°），每段 13.5°；相邻段留 0.6° 的缝。
  const percent = 'Max(0, Min(100, Round(percent)))'
  const segments = Array.from({ length: 20 }, (_, index) => {
    const from = -135 + index * 13.5
    const to = from + 12.9
    const threshold = (index + 1) * 5
    return path(
      ringWedgePath(cx, cy, 48, 60, from, to),
      `(${percent}) >= ${threshold} ? accentColor : '#eceef2'`
    )
  }).join('')
  return `<circle cx="${cx}" cy="${cy}" r="36" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="1.5"/>` +
    segments +
    label(74, cy + 6, `{{Max(0, Min(100, Round(percent)))}}%`, 'textColor', 15) +
    label(74, 142, `{{label}}`, 'mutedColor', 10)
}

/** 横向跷板：白色面板在左右两半换位，方向比竖向更贴合横排表格。 */
function rockerHorizontal() {
  return rect(10, 12, 96, 32, "on ? accentColor : '#dcdfe6'", 8, "on ? accentColor : '#c8c9cc'", 1) +
    `<rect :x="on ? 55 : 13" y="15" width="44" height="26" rx="6" fill="#ffffff"/>` +
    label(58, 52, `{{on ? onText : offText}}`, 'mutedColor', 9)
}

/** 横条带灯开关：左侧灯珠、中间文字、右侧通断文案，适合做一列设备启停位。 */
function illuminatedBar() {
  const width = 200
  const height = 56
  return rect(1, 1, width - 2, height - 2, 'background', 8, "on ? accentColor : borderColor", 1.2) +
    `<circle cx="26" cy="28" r="9" ${paint('fill', "on ? accentColor : '#eef0f3'")} ${paint('stroke', "on ? accentColor : '#c8c9cc'")} stroke-width="2"/>` +
    label(96, 33, `{{label}}`, "on ? textColor : mutedColor", 11) +
    label(172, 33, `{{on ? onText : offText}}`, "on ? accentColor : '#909399'", 10)
}

/** 八位拨码：权重 1…128，`bits` 的第 n 位决定第 n 个拨柄的上下。 */
function dipEight() {
  const width = 268
  const height = 66
  // 8 位等距排布：首末中心各留 18px，间距 (268-36)/7 ≈ 33.14。
  const centers = Array.from({ length: 8 }, (_, index) => Math.round((18 + index * 33.14) * 100) / 100)
  return rect(1, 1, width - 2, height - 2, 'background', 6, 'borderColor', 1) +
    centers
      .map((cx, index) => {
        const weight = 2 ** index
        // 先取整再夹到 0…255：参数面板只承诺 8 位，越界值不该「借」高位产生意外亮灭。
        const up = `Int(Max(0, Min(255, Round(bits))) / ${weight}) % 2 === 1`
        return rect(cx - 9, 12, 18, 30, '#f7f8fa', 3, 'borderColor', 1) +
          `<rect x="${cx - 6}" :y="${up} ? 14 : 27" width="12" height="14" rx="2.5" ${paint('fill', `${up} ? accentColor : '#c0c4cc'`)}/>` +
          label(cx, 55, `${weight}`, 'mutedColor', 8)
      })
      .join('')
}

/** 档位滑块：轨道上三段刻度，把手吸附到 `position`（1…3）对应的停位。 */
function stepSlide() {
  const width = 220
  const height = 56
  const stops = [46, 110, 174]
  const pos = 'Max(1, Min(3, Round(position)))'
  // 停位用 v-if 挑一根线，避免把手做「位置乘间距」的乘法后再吸附。
  const handle = stops
    .map((x, index) => `<circle v-if="(${pos}) === ${index + 1}" cx="${x}" cy="28" r="9" fill="#ffffff" ${paint('stroke', 'accentColor')} stroke-width="2"/>`)
    .join('')
  const filled = stops
    .map((x, index) => `<rect v-if="(${pos}) === ${index + 1}" x="46" y="25" width="${x - 46}" height="6" rx="3" ${paint('fill', 'accentColor')}/>`)
    .join('')
  return label(46, 20, `{{leftText}}`, 'mutedColor', 9) +
    label(174, 20, `{{rightText}}`, 'mutedColor', 9) +
    rect(46, 25, 128, 6, '#dcdfe6', 3) +
    filled +
    stops.map(x => `<circle cx="${x}" cy="28" r="3" ${paint('fill', '#c0c4cc')}/>`).join('') +
    handle +
    label(110, 50, `{{positionText}}`, 'textColor', 10)
}

// 新增 14 个操作件的参数声明：每个模板里出现的自由变量都必须在这里出现，
// 缺一个就会在求值时抛「未定义变量」，整只图元回退成静态 parts。
const miniToggleProperties = [
  ...common,
  boolean('on', '是否合上', true),
  text('label', '标签', '远程')
]
const tripleProperties = [
  ...common,
  boolean('on1', '一路合上', true),
  boolean('on2', '二路断开', false),
  boolean('on3', '三路合上', true),
  text('name1', '一路名称', '1# 泵'),
  text('name2', '二路名称', '2# 泵'),
  text('name3', '三路名称', '3# 泵')
]
const rotaryFourProperties = [
  ...common,
  number('position', '档位 1-4', 1),
  text('label', '标签', '控制方式'),
  text('valueText', '档位文字', '停止')
]
const rotaryLabeledProperties = [
  ...common,
  number('position', '档位 1-3', 2),
  text('title', '标题', '就地操作'),
  text('leftText', '左档', '手动'),
  text('midText', '中档', '停止'),
  text('rightText', '右档', '自动')
]
const stopProperties = [
  ...common,
  boolean('pressed', '是否按下', false),
  color('stopColor', '按钮颜色', '#c0392b'),
  text('label', '按钮文字', '急停'),
  text('onText', '按下文字', '已拍下'),
  text('offText', '复位文字', '正常')
]
const pushProperties = [
  ...common,
  boolean('pressed', '是否按下', false),
  text('label', '按钮文字', '启动'),
  text('onText', '按下文字', '已按下'),
  text('offText', '复位文字', '待操作')
]
const pedalProperties = [
  ...common,
  boolean('pressed', '是否踩下', false),
  text('label', '标签', '脚踏'),
  text('onText', '踩下文字', '已踩下'),
  text('offText', '松开文字', '未踩下')
]
const isolatorProperties = [
  ...common,
  number('position', '档位 1-3', 2),
  text('title', '标题', '隔离开关'),
  text('leftText', '左档', '合'),
  text('midText', '中档', '停'),
  text('rightText', '右档', '分')
]
const joystickProperties = [
  ...common,
  number('direction', '方向 1 上 2 右 3 下 4 左 5 中', 5),
  text('label', '标签', '摇杆'),
  text('directionText', '方向文字', '居中')
]
const percentDialProperties = [
  ...common,
  number('percent', '百分比', 60),
  text('label', '标签', '给定')
]
const rockerHorizontalProperties = [
  ...common,
  boolean('on', '是否合上', true),
  text('onText', '打开文字', '已合'),
  text('offText', '关闭文字', '已分')
]
const illuminatedBarProperties = [
  ...common,
  boolean('on', '是否合上', true),
  text('label', '标签', '1# 泵'),
  text('onText', '运行文字', '运行'),
  text('offText', '停机文字', '停机')
]
const dipEightProperties = [...common, number('bits', '拨码值 0-255', 85)]
const stepSlideProperties = [
  ...common,
  number('position', '档位 1-3', 2),
  text('leftText', '左档', '低速'),
  text('rightText', '右档', '高速'),
  text('positionText', '档位文字', '中速')
]

const pillProperties = [...common, boolean('on', '是否合上', true), text('label', '标签', '远程')]
const squareProperties = [...common, boolean('on', '是否合上', true), text('label', '标签', '就地')]
const textProperties = [...common, boolean('on', '是否合上', true), text('onText', '打开文字', '开'), text('offText', '关闭文字', '关')]
const rockerProperties = [...common, boolean('on', '是否合上', true), text('onText', '打开文字', '开'), text('offText', '关闭文字', '关')]
const slideProperties = [
  ...common,
  number('percent', '开度百分比', 60),
  text('label', '标签', '开度'),
  text('percentText', '读数文字', '60%')
]
const pairProperties = [
  ...common,
  boolean('on1', '一路合上', true),
  boolean('on2', '二路断开', false),
  text('name1', '一路名称', '1# 泵'),
  text('name2', '二路名称', '2# 泵')
]
const knobProperties = [...common, number('position', '档位 1-9', 5), text('label', '标签', '手动')]
const knobScaleProperties = [
  ...common,
  number('position', '档位 1-9', 3),
  text('valueText', '档位文字', '30%')
]
const selectorProperties = [
  ...common,
  number('position', '档位 1-3', 2),
  text('title', '标题', '控制方式'),
  text('leftText', '左档', '手动'),
  text('midText', '中档', '停止'),
  text('rightText', '右档', '自动')
]
const keyProperties = [
  ...common,
  boolean('on', '是否合上', false),
  text('label', '标签', '钥匙开关'),
  text('onText', '打开文字', '已授权'),
  text('offText', '关闭文字', '未授权'),
  color('okColor', '合上颜色', '#18a058')
]
const dipProperties = [...common, number('bits', '拨码值 0-15', 5)]
const illuminatedProperties = [
  ...common,
  boolean('on', '是否合上', true),
  text('label', '按钮文字', '启动'),
  text('onText', '打开文字', '运行'),
  text('offText', '关闭文字', '停止'),
  color('okColor', '运行颜色', '#18a058')
]
const limitProperties = [
  ...common,
  boolean('on', '是否触发', false),
  text('label', '标签', '限位'),
  text('onText', '触发文字', '已触发'),
  text('offText', '复位文字', '未触发'),
  color('okColor', '触发颜色', '#18a058')
]
const verticalProperties = [
  ...common,
  number('percent', '开度百分比', 40),
  text('label', '标签', '开度'),
  text('percentText', '读数文字', '40%')
]

const control = (id, name, width, height, source, properties) =>
  createSymbol({ category: '开关·旋钮', id, name, width, height, source, properties })

export const SWITCH_WIDGET_CODES = {
  pill: 'switch-pill',
  square: 'switch-square',
  text: 'switch-text',
  rocker: 'switch-rocker',
  slide: 'switch-slide',
  pair: 'switch-pair',
  knob: 'switch-knob',
  knobScale: 'switch-knob-scale',
  selector: 'switch-selector',
  key: 'switch-key',
  dip: 'switch-dip',
  illuminated: 'switch-illuminated',
  limit: 'switch-limit',
  vertical: 'switch-slider-vertical',
  miniToggle: 'switch-mini-toggle',
  triple: 'switch-triple',
  rotaryFour: 'switch-rotary-four',
  rotaryLabeled: 'switch-rotary-labeled',
  emergencyStop: 'switch-emergency-stop',
  push: 'switch-push',
  pedal: 'switch-pedal',
  isolator: 'switch-isolator',
  joystick: 'switch-joystick',
  percentDial: 'switch-percent-dial',
  rockerHorizontal: 'switch-rocker-h',
  illuminatedBar: 'switch-illuminated-bar',
  dipEight: 'switch-dip8',
  stepSlide: 'switch-step-slide'
}

export const SWITCH_WIDGETS_PLUGIN = {
  id: 'switch-widgets',
  symbols: [
    control(SWITCH_WIDGET_CODES.pill, '拨动开关', 156, 40, pillSwitch(), pillProperties),
    control(SWITCH_WIDGET_CODES.square, '方形拨动', 132, 40, squareSwitch(), squareProperties),
    control(SWITCH_WIDGET_CODES.text, '文字拨动', 168, 40, textSwitch(), textProperties),
    control(SWITCH_WIDGET_CODES.rocker, '跷板开关', 68, 86, rockerSwitch(), rockerProperties),
    control(SWITCH_WIDGET_CODES.slide, '滑块开关', 200, 44, slideSwitch(), slideProperties),
    control(SWITCH_WIDGET_CODES.pair, '双联开关', 200, 64, pairSwitch(), pairProperties),
    control(SWITCH_WIDGET_CODES.knob, '旋钮', 120, 124, knobBasic(), knobProperties),
    control(SWITCH_WIDGET_CODES.knobScale, '刻度旋钮', 150, 156, knobScale(), knobScaleProperties),
    control(SWITCH_WIDGET_CODES.selector, '转换开关', 176, 132, selectorSwitch(), selectorProperties),
    control(SWITCH_WIDGET_CODES.key, '钥匙开关', 96, 124, keySwitch(), keyProperties),
    control(SWITCH_WIDGET_CODES.dip, '拨码开关', 152, 66, dipSwitch(), dipProperties),
    control(SWITCH_WIDGET_CODES.illuminated, '带灯开关', 96, 96, illuminatedSwitch(), illuminatedProperties),
    control(SWITCH_WIDGET_CODES.limit, '限位开关', 132, 92, limitSwitch(), limitProperties),
    control(SWITCH_WIDGET_CODES.vertical, '竖向滑块', 56, 164, verticalSlider(), verticalProperties),
    control(SWITCH_WIDGET_CODES.miniToggle, '小型拨钮', 96, 44, miniToggle(), miniToggleProperties),
    control(SWITCH_WIDGET_CODES.triple, '三联开关', 260, 64, tripleSwitch(), tripleProperties),
    control(SWITCH_WIDGET_CODES.rotaryFour, '四档旋钮', 132, 140, rotaryFour(), rotaryFourProperties),
    control(SWITCH_WIDGET_CODES.rotaryLabeled, '带标签旋钮', 168, 168, rotaryLabeled(), rotaryLabeledProperties),
    control(SWITCH_WIDGET_CODES.emergencyStop, '急停按钮', 112, 128, emergencyStop(), stopProperties),
    control(SWITCH_WIDGET_CODES.push, '按钮开关', 96, 100, pushButton(), pushProperties),
    control(SWITCH_WIDGET_CODES.pedal, '脚踏开关', 132, 112, pedalSwitch(), pedalProperties),
    control(SWITCH_WIDGET_CODES.isolator, '隔离开关', 148, 134, isolatorSwitch(), isolatorProperties),
    control(SWITCH_WIDGET_CODES.joystick, '摇杆', 132, 140, joystick(), joystickProperties),
    control(SWITCH_WIDGET_CODES.percentDial, '百分比拨盘', 148, 152, percentDial(), percentDialProperties),
    control(SWITCH_WIDGET_CODES.rockerHorizontal, '横向跷板', 116, 56, rockerHorizontal(), rockerHorizontalProperties),
    control(SWITCH_WIDGET_CODES.illuminatedBar, '横条带灯开关', 200, 56, illuminatedBar(), illuminatedBarProperties),
    control(SWITCH_WIDGET_CODES.dipEight, '八位拨码', 268, 66, dipEight(), dipEightProperties),
    control(SWITCH_WIDGET_CODES.stepSlide, '档位滑块', 220, 56, stepSlide(), stepSlideProperties)
  ]
}
