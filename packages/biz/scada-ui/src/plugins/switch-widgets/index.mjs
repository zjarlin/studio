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
  // 圆心下移到 70：中间档的指针竖直朝上，端点 y = 30 才不会顶到 y=22 的标题基线。
  const cy = 70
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
  // 两端标签上移到 y=14：把手 r=9 占 19…37，标签底边 15.8 才不会被第三档的把手压住。
  return label(46, 14, `{{leftText}}`, 'mutedColor', 9) +
    label(174, 14, `{{rightText}}`, 'mutedColor', 9) +
    rect(46, 25, 128, 6, '#dcdfe6', 3) +
    filled +
    stops.map(x => `<circle cx="${x}" cy="28" r="3" ${paint('fill', '#c0c4cc')}/>`).join('') +
    handle +
    label(110, 50, `{{positionText}}`, 'textColor', 10)
}

/** 带灯旋钮：外圈灯环随 `lit` 点亮，三档指针与下方三档文字共用同一个夹取判定。 */
function lampKnob() {
  const cx = 66
  const cy = 60
  // 三档先夹取：指针与文字高亮共用同一个判定，越界值稳定落在左右两端。
  const pos = 'Max(1, Min(3, Round(position)))'
  return label(66, 18, `{{title}}`, 'textColor', 11) +
    `<circle cx="${cx}" cy="${cy}" r="34" fill="none" ${paint('stroke', "lit ? lightColor : '#d5d8de'")} stroke-width="3"/>` +
    `<circle cx="${cx}" cy="${cy}" r="26" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="1.5"/>` +
    knobPointer(cx, cy, 20, [-90, 0, 90], 'accentColor', 4, (n) => `(${pos}) === ${n}`) +
    `<circle cx="${cx}" cy="${cy}" r="5" ${paint('fill', 'textColor')}/>` +
    label(22, 112, `{{leftText}}`, `(${pos}) === 1 ? textColor : mutedColor`, 9) +
    label(66, 112, `{{midText}}`, `(${pos}) === 2 ? textColor : mutedColor`, 9) +
    label(110, 112, `{{rightText}}`, `(${pos}) === 3 ? textColor : mutedColor`, 9) +
    label(66, 130, `{{lit ? onText : offText}}`, "lit ? lightColor : mutedColor", 9)
}

/** 点动按钮：按下时内盘下沉、底色转强调色，第三行写明「按住生效」这类操作提示。 */
function momentary() {
  return `<circle cx="52" cy="44" r="30" ${paint('fill', '#f2f4f7')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    `<circle cx="52" :cy="pressed ? 46 : 44" r="20" ${paint('fill', "pressed ? accentColor : '#ffffff'")} ${paint('stroke', 'borderColor')} stroke-width="1.5"/>` +
    dynLabel(52, 'pressed ? 50 : 48', '{{label}}', "pressed ? '#ffffff' : textColor", 10) +
    label(52, 88, `{{pressed ? onText : offText}}`, 'pressed ? accentColor : mutedColor', 9) +
    label(52, 102, `{{hintText}}`, 'mutedColor', 9)
}

/** 钥匙转换开关：锁芯里一根竖槽随档位转到左/中/右，三档文字在下方一排。 */
function keySelector() {
  const width = 156
  const height = 150
  const cx = 78
  const cy = 62
  // 三档先夹取：槽角度与文字高亮共用同一个判定。
  const pos = 'Max(1, Min(3, Round(position)))'
  // 槽端点在建模板时按角度算成常量：表达式白名单没有三角函数。
  const slot = [-90, 0, 90]
    .map((degree, index) => {
      const [x, y] = polar(cx, cy, 17, degree)
      return `<line v-if="(${pos}) === ${index + 1}" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" ${paint('stroke', 'accentColor')} stroke-width="4"/>`
    })
    .join('')
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(78, 22, `{{title}}`, 'textColor', 11) +
    `<circle cx="${cx}" cy="${cy}" r="22" ${paint('fill', '#f7f8fa')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    slot +
    `<circle cx="${cx}" cy="${cy}" r="4" ${paint('fill', 'textColor')}/>` +
    label(26, 118, `{{leftText}}`, `(${pos}) === 1 ? textColor : mutedColor`, 9) +
    label(78, 118, `{{midText}}`, `(${pos}) === 2 ? textColor : mutedColor`, 9) +
    label(130, 118, `{{rightText}}`, `(${pos}) === 3 ? textColor : mutedColor`, 9) +
    label(78, 136, `{{positionText}}`, 'mutedColor', 9)
}

/** 十档刻度旋钮：十档各一根指针，档位数字沿外圈 28° 等分排布。 */
function tenKnob() {
  const cx = 84
  // 表盘中心下移到 96：顶部两个刻度数字（±14°）落在 y≈39，与标题（y=22）留出 14px。
  const cy = 96
  // 十档铺在 252° 内（-126°…+126°），相邻档 28°，首末档关于正上方对称。
  const stops = Array.from({ length: 10 }, (_, index) => -126 + index * 28)
  const pos = 'Max(1, Min(10, Round(position)))'
  // 档位数字落在刻度外圈 r=62：与刻度线（r=44…50）之间留 12px，不压线。
  const numbers = stops
    .map((degree, index) => {
      const [x, y] = polar(cx, cy, 62, degree)
      return `<text x="${x}" y="${y + 3}" font-size="8" ${paint('fill', 'mutedColor')}>${index + 1}</text>`
    })
    .join('')
  return label(84, 22, `{{title}}`, 'textColor', 11) +
    `<circle cx="${cx}" cy="${cy}" r="40" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="1.5"/>` +
    knobTicks(cx, cy, 44, 50, stops) +
    knobPointer(cx, cy, 32, stops, 'accentColor', 3, (n) => `(${pos}) === ${n}`) +
    `<circle cx="${cx}" cy="${cy}" r="5" ${paint('fill', 'textColor')}/>` +
    numbers +
    label(84, 160, `{{valueText}}`, 'textColor', 11) +
    label(84, 174, `{{label}}`, 'mutedColor', 9)
}

/** 提升手柄：三档手柄 + 上方弧形行程槽，停位用 v-if 挑一根粗线。 */
function handle() {
  const width = 120
  const height = 150
  const cx = 60
  const cy = 86
  const pos = 'Max(1, Min(3, Round(position)))'
  // 三个停位 -60°/0°/+60°，端点与弧形槽半径在建模板时算成常量。
  const grip = [-60, 0, 60]
    .map((degree, index) => {
      const [x, y] = polar(cx, cy, 44, degree)
      return `<line v-if="(${pos}) === ${index + 1}" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" ${paint('stroke', 'accentColor')} stroke-width="7"/>` +
        `<circle v-if="(${pos}) === ${index + 1}" cx="${x}" cy="${y}" r="8" ${paint('fill', 'accentColor')}/>`
    })
    .join('')
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(60, 22, `{{title}}`, 'textColor', 11) +
    path(arcPath(cx, cy, 46, -60, 60), 'none', 'borderColor', 2) +
    `<circle cx="${cx}" cy="${cy}" r="12" ${paint('fill', '#f2f4f7')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    grip +
    label(20, 118, `{{leftText}}`, `(${pos}) === 1 ? textColor : mutedColor`, 9) +
    label(60, 118, `{{midText}}`, `(${pos}) === 2 ? textColor : mutedColor`, 9) +
    label(100, 118, `{{rightText}}`, `(${pos}) === 3 ? textColor : mutedColor`, 9) +
    label(60, 136, `{{positionText}}`, 'mutedColor', 9)
}

/** 断路器：合/分手柄上下换位，右上角跳闸灯单独一盏（跳闸与分闸不是同一件事）。 */
function breaker() {
  const width = 132
  const height = 130
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    `<rect x="44" y="24" width="44" height="68" rx="6" ${paint('fill', '#f7f8fa')} ${paint('stroke', 'borderColor')} stroke-width="1.5"/>` +
    `<rect x="52" :y="on ? 30 : 62" width="28" height="24" rx="4" ${paint('fill', "on ? accentColor : '#c0c4cc'")}/>` +
    `<circle cx="104" cy="34" r="6" ${paint('fill', "tripped ? stopColor : '#e4e7ed'")}/>` +
    label(104, 54, `{{tripText}}`, "tripped ? stopColor : mutedColor", 8) +
    label(66, 106, `{{label}}`, 'textColor', 10) +
    label(66, 122, `{{on ? onText : offText}}`, "on ? okColor : mutedColor", 9)
}

/** 鼓形控制器：带三档刻度的方向盘，手柄线指向正转/停/反转。 */
function drumController() {
  const width = 180
  const height = 150
  const cx = 90
  const cy = 64
  const pos = 'Max(1, Min(3, Round(position)))'
  // 三档 -90°/0°/+90°：正转在左、停在正上、反转在右，与文字顺序一致。
  const stops = [-90, 0, 90]
  const grip = stops
    .map((degree, index) => {
      const [x, y] = polar(cx, cy, 22, degree)
      return `<line v-if="(${pos}) === ${index + 1}" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" ${paint('stroke', 'accentColor')} stroke-width="5"/>` +
        `<circle v-if="(${pos}) === ${index + 1}" cx="${x}" cy="${y}" r="6" ${paint('fill', 'accentColor')}/>`
    })
    .join('')
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(90, 22, `{{title}}`, 'textColor', 11) +
    knobTicks(cx, cy, 32, 38, stops) +
    `<circle cx="${cx}" cy="${cy}" r="30" ${paint('fill', '#f7f8fa')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    `<circle cx="${cx}" cy="${cy}" r="9" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="1.5"/>` +
    grip +
    label(32, 118, `{{leftText}}`, `(${pos}) === 1 ? textColor : mutedColor`, 9) +
    label(90, 118, `{{midText}}`, `(${pos}) === 2 ? textColor : mutedColor`, 9) +
    label(148, 118, `{{rightText}}`, `(${pos}) === 3 ? textColor : mutedColor`, 9) +
    label(90, 136, `{{positionText}}`, 'mutedColor', 9)
}

/** 四联拨钮：2×2 四路独立通断，每路带自己的名称，适合设备小卡的四路启停位。 */
function quadToggle() {
  const width = 220
  const height = 112
  const cells = [[58, 30, 1], [162, 30, 2], [58, 76, 3], [162, 76, 4]]
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    cells
      .map(([cx, cy, n]) =>
        label(cx, cy, `{{name${n}}}`, 'textColor', 9) +
        rect(cx - 20, cy + 4, 40, 16, `on${n} ? accentColor : '#dcdfe6'`, 8) +
        `<circle :cx="on${n} ? ${cx + 11} : ${cx - 11}" cy="${cy + 12}" r="6" fill="#ffffff"/>`)
      .join('')
}

/** 竖向档位滑块：三档竖排，档位 1 在下、3 在上，与「越大越靠上」的直觉一致。 */
function verticalStep() {
  const width = 68
  const height = 180
  // 三个停位按 1→下、2→中、3→上排：y 越小档位越高。
  const stops = [[1, 144], [2, 90], [3, 36]]
  const pos = 'Max(1, Min(3, Round(position)))'
  const handle = stops
    .map(([code, y]) => `<circle v-if="(${pos}) === ${code}" cx="33" cy="${y}" r="9" fill="#ffffff" ${paint('stroke', 'accentColor')} stroke-width="2"/>`)
    .join('')
  const filled = stops
    .map(([code, y]) => `<rect v-if="(${pos}) === ${code}" x="30" y="${y}" width="6" height="${144 - y}" ${paint('fill', 'accentColor')}/>`)
    .join('')
  return label(34, 20, `{{title}}`, 'textColor', 9) +
    rect(30, 30, 6, 120, '#dcdfe6', 3) +
    filled +
    stops.map(([, y]) => `<circle cx="33" cy="${y}" r="3" ${paint('fill', '#c0c4cc')}/>`).join('') +
    stops.map(([code, y]) => `<text x="50" y="${y + 3}" font-size="8" ${paint('fill', `(${pos}) === ${code} ? textColor : mutedColor`)}>${code}</text>`).join('') +
    handle +
    label(34, 170, `{{positionText}}`, 'mutedColor', 9)
}

/** 百分比旋钮：20 段外环随百分比点亮，中间是旋钮面与百分比读数。 */
function percentKnob() {
  const cx = 78
  const cy = 66
  // 20 段铺满 270°（-135° → +135°），每段 13.5°，与百分比拨盘同一套分段口径。
  const percent = 'Max(0, Min(100, Round(percent)))'
  const segments = Array.from({ length: 20 }, (_, index) => {
    const from = -135 + index * 13.5
    const to = from + 12.9
    const threshold = (index + 1) * 5
    return path(
      ringWedgePath(cx, cy, 52, 62, from, to),
      `(${percent}) >= ${threshold} ? accentColor : '#eceef2'`
    )
  }).join('')
  return segments +
    `<circle cx="${cx}" cy="${cy}" r="38" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="1.5"/>` +
    label(78, cy + 6, `{{Max(0, Min(100, Round(percent)))}}%`, 'textColor', 16) +
    label(78, 150, `{{label}}`, 'mutedColor', 10)
}

/** 急停带钥匙复位：蘑菇头下方多一个钥匙锁孔，拍下与复位是两种动作。 */
function emergencyKey() {
  return `<circle cx="60" :cy="pressed ? 49 : 46" r="30" ${paint('fill', "pressed ? '#a93226' : stopColor")}/>` +
    `<circle cx="60" :cy="pressed ? 49 : 46" r="22" ${paint('fill', "pressed ? '#c0392b' : '#e74c3c'")}/>` +
    // 白色十字用两根粗线拼：模板不支持 transform，不能旋转一个符号。
    `<line x1="60" :y1="pressed ? 39 : 36" x2="60" :y2="pressed ? 59 : 56" stroke="#ffffff" stroke-width="4"/>` +
    `<line x1="50" :y1="pressed ? 49 : 46" x2="70" :y2="pressed ? 49 : 46" stroke="#ffffff" stroke-width="4"/>` +
    `<circle cx="60" cy="96" r="12" ${paint('fill', '#f7f8fa')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    `<line x1="60" y1="88" x2="60" y2="104" ${paint('stroke', 'mutedColor')} stroke-width="3"/>` +
    label(60, 126, `{{pressed ? onText : offText}}`, 'pressed ? stopColor : mutedColor', 9)
}

/** 刀开关：静触点 + 动触刀，合闸时触刀落到右触点，分闸时抬起 38px。 */
function knifeSwitch() {
  const width = 168
  const height = 120
  return rect(20, 84, 128, 14, '#f2f4f7', 4, 'borderColor', 1) +
    `<circle cx="36" cy="84" r="5" ${paint('fill', 'textColor')}/>` +
    `<circle cx="132" cy="84" r="5" ${paint('fill', "on ? accentColor : '#c0c4cc'")}/>` +
    // 触刀一端固定在左触点，另一端随通断落到右触点或抬起：只有 :y2 参与求值。
    `<line x1="36" y1="84" x2="132" :y2="on ? 84 : 46" ${paint('stroke', "on ? accentColor : mutedColor")} stroke-width="5"/>` +
    label(84, 24, `{{label}}`, 'textColor', 10) +
    label(84, 112, `{{on ? onText : offText}}`, "on ? okColor : mutedColor", 9)
}

/** 十字摇杆：底座 + 四个方向灯 + 摇杆头，方向灯只亮当前那一盏。 */
function joystickCross() {
  const cx = 74
  const cy = 72
  // 四个方向灯落在 r=48 的十字上，摇杆头落在 r=20 的十字上，两组互不重叠。
  const dirs = [[1, 0], [2, 0], [3, 0], [4, 0]]
  const lamps = [[0, -48], [48, 0], [0, 48], [-48, 0]]
  const head = [[0, -20], [20, 0], [0, 20], [-20, 0]]
  const dir = 'Max(1, Min(5, Round(direction)))'
  const lights = dirs
    .map(([code], index) => {
      const [dx, dy] = lamps[index]
      return `<circle cx="${cx + dx}" cy="${cy + dy}" r="6" ${paint('fill', `(${dir}) === ${code} ? accentColor : '#e4e7ed'`)}/>`
    })
    .join('')
  const stick = head
    .map(([dx, dy], index) => {
      const code = index + 1
      return `<line v-if="(${dir}) === ${code}" x1="${cx}" y1="${cy}" x2="${cx + dx}" y2="${cy + dy}" ${paint('stroke', 'mutedColor')} stroke-width="4"/>` +
        `<circle v-if="(${dir}) === ${code}" cx="${cx + dx}" cy="${cy + dy}" r="11" ${paint('fill', 'accentColor')}/>`
    })
    .join('')
  // 居中档（5）没有偏移，单独一颗摇杆头压在底座中心。
  const center = `<circle v-if="(${dir}) === 5" cx="${cx}" cy="${cy}" r="11" ${paint('fill', 'accentColor')}/>`
  return `<circle cx="${cx}" cy="${cy}" r="34" ${paint('fill', '#f2f4f7')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    lights + stick + center +
    // 下方向灯落在 y=114…126，文字必须从 129 起排，否则「十字摇杆」会压住灯珠。
    label(74, 139, `{{label}}`, 'textColor', 10) +
    label(74, 153, `{{directionText}}`, 'mutedColor', 9)
}

/** 操作开关组：三行「名称 + 轨道 + 状态文案」，一列设备启停位。 */
function switchBank() {
  const width = 280
  const height = 84
  const rows = [[20, 1], [44, 2], [68, 3]]
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    rows
      .map(([y, n]) =>
        label(36, y, `{{name${n}}}`, 'textColor', 9) +
        rect(100, y - 9, 46, 18, `on${n} ? accentColor : '#dcdfe6'`, 9) +
        `<circle :cx="on${n} ? 138 : 108" cy="${y}" r="7" fill="#ffffff"/>` +
        label(200, y, `{{on${n} ? onText : offText}}`, `on${n} ? okColor : mutedColor`, 9))
      .join('')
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

// 第二批扩展操作件（28 → 42）的参数声明：同样遵循「模板里出现的自由变量都要在这里」。
// 带灯旋钮与百分比类多了 lightColor / stopColor / okColor 这几种语义色。
const lampKnobProperties = [
  ...common,
  boolean('lit', '是否点亮', true),
  number('position', '档位 1-3', 2),
  text('title', '标题', '就地操作'),
  text('leftText', '左档', '手动'),
  text('midText', '中档', '停止'),
  text('rightText', '右档', '自动'),
  text('onText', '点亮文字', '允许操作'),
  text('offText', '熄灭文字', '禁止操作'),
  color('lightColor', '灯环颜色', '#2f7cf6')
]
const momentaryProperties = [
  ...common,
  boolean('pressed', '是否按下', false),
  text('label', '按钮文字', '点动'),
  text('onText', '按下文字', '已按下'),
  text('offText', '复位文字', '待操作'),
  text('hintText', '操作提示', '按住生效')
]
const keySelectorProperties = [
  ...common,
  number('position', '档位 1-3', 2),
  text('title', '标题', '钥匙选择'),
  text('leftText', '左档', '就位'),
  text('midText', '中档', '停止'),
  text('rightText', '右档', '退出'),
  text('positionText', '档位文字', '当前：停止')
]
const tenKnobProperties = [
  ...common,
  number('position', '档位 1-10', 5),
  text('title', '标题', '给定档位'),
  text('valueText', '读数文字', '5 档'),
  text('label', '标签', '频率给定')
]
const handleProperties = [
  ...common,
  number('position', '档位 1-3', 2),
  text('title', '标题', '提升手柄'),
  text('leftText', '左档', '上升'),
  text('midText', '中档', '停止'),
  text('rightText', '右档', '下降'),
  text('positionText', '档位文字', '当前：停止')
]
const breakerProperties = [
  ...common,
  boolean('on', '是否合闸', false),
  boolean('tripped', '是否跳闸', false),
  text('label', '标签', '断路器'),
  text('onText', '合闸文字', '已合闸'),
  text('offText', '分闸文字', '已分闸'),
  text('tripText', '跳闸文字', '跳闸'),
  color('okColor', '合闸颜色', '#18a058'),
  color('stopColor', '跳闸颜色', '#c0392b')
]
const drumProperties = [
  ...common,
  number('position', '档位 1-3', 2),
  text('title', '标题', '鼓形控制器'),
  text('leftText', '左档', '正转'),
  text('midText', '中档', '停止'),
  text('rightText', '右档', '反转'),
  text('positionText', '档位文字', '当前：停止')
]
const quadProperties = [
  ...common,
  boolean('on1', '一路合上', true),
  boolean('on2', '二路断开', false),
  boolean('on3', '三路合上', false),
  boolean('on4', '四路断开', true),
  text('name1', '一路名称', '1# 泵'),
  text('name2', '二路名称', '2# 泵'),
  text('name3', '三路名称', '3# 泵'),
  text('name4', '四路名称', '4# 泵')
]
const verticalStepProperties = [
  ...common,
  number('position', '档位 1-3', 2),
  text('title', '标题', '档位'),
  text('positionText', '档位文字', '第 2 档')
]
const percentKnobProperties = [
  ...common,
  number('percent', '百分比', 60),
  text('label', '标签', '阀门开度')
]
const emergencyKeyProperties = [
  ...common,
  boolean('pressed', '是否拍下', false),
  text('onText', '拍下文字', '已拍下 · 待复位'),
  text('offText', '复位文字', '正常'),
  color('stopColor', '按钮颜色', '#c0392b')
]
const knifeProperties = [
  ...common,
  boolean('on', '是否合闸', true),
  text('label', '标签', '刀开关'),
  text('onText', '合闸文字', '已合'),
  text('offText', '分闸文字', '已分'),
  color('okColor', '合闸颜色', '#18a058')
]
const joystickCrossProperties = [
  ...common,
  number('direction', '方向 1 上 2 右 3 下 4 左 5 中', 5),
  text('label', '标签', '十字摇杆'),
  text('directionText', '方向文字', '居中')
]
const switchBankProperties = [
  ...common,
  boolean('on1', '一路合上', true),
  boolean('on2', '二路断开', false),
  boolean('on3', '三路合上', true),
  text('name1', '一路名称', '1# 泵'),
  text('name2', '二路名称', '2# 泵'),
  text('name3', '三路名称', '3# 泵'),
  text('onText', '合上文字', '运行'),
  text('offText', '断开文字', '停机'),
  color('okColor', '运行颜色', '#18a058')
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
  stepSlide: 'switch-step-slide',
  lampKnob: 'switch-lamp-knob',
  momentary: 'switch-momentary',
  keySelector: 'switch-key-selector',
  tenKnob: 'switch-rotary-ten',
  handle: 'switch-handle',
  breaker: 'switch-breaker',
  drum: 'switch-drum',
  quad: 'switch-quad-toggle',
  verticalStep: 'switch-step-vertical',
  percentKnob: 'switch-percent-knob',
  emergencyKey: 'switch-emergency-key',
  knife: 'switch-knife',
  joystickCross: 'switch-joystick-cross',
  switchBank: 'switch-bank'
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
    control(SWITCH_WIDGET_CODES.stepSlide, '档位滑块', 220, 56, stepSlide(), stepSlideProperties),
    control(SWITCH_WIDGET_CODES.lampKnob, '带灯旋钮', 132, 140, lampKnob(), lampKnobProperties),
    control(SWITCH_WIDGET_CODES.momentary, '点动按钮', 104, 112, momentary(), momentaryProperties),
    control(SWITCH_WIDGET_CODES.keySelector, '钥匙选择开关', 156, 150, keySelector(), keySelectorProperties),
    control(SWITCH_WIDGET_CODES.tenKnob, '十档旋钮', 168, 184, tenKnob(), tenKnobProperties),
    control(SWITCH_WIDGET_CODES.handle, '提升手柄', 120, 150, handle(), handleProperties),
    control(SWITCH_WIDGET_CODES.breaker, '断路器', 132, 130, breaker(), breakerProperties),
    control(SWITCH_WIDGET_CODES.drum, '鼓形控制器', 180, 150, drumController(), drumProperties),
    control(SWITCH_WIDGET_CODES.quad, '四联拨钮', 220, 112, quadToggle(), quadProperties),
    control(SWITCH_WIDGET_CODES.verticalStep, '竖向档位滑块', 68, 180, verticalStep(), verticalStepProperties),
    control(SWITCH_WIDGET_CODES.percentKnob, '百分比旋钮', 156, 162, percentKnob(), percentKnobProperties),
    control(SWITCH_WIDGET_CODES.emergencyKey, '钥匙复位急停', 120, 136, emergencyKey(), emergencyKeyProperties),
    control(SWITCH_WIDGET_CODES.knife, '刀开关', 168, 120, knifeSwitch(), knifeProperties),
    control(SWITCH_WIDGET_CODES.joystickCross, '十字摇杆', 148, 156, joystickCross(), joystickCrossProperties),
    control(SWITCH_WIDGET_CODES.switchBank, '操作开关组', 280, 84, switchBank(), switchBankProperties)
  ]
}
