import {
  color,
  common,
  createSymbol,
  dot,
  label,
  line,
  paint,
  path,
  rect,
  text,
  boolean,
  number
} from '../widget-kit.mjs'

// 按钮图元族：补足基础控件里只有三枚按钮的缺口，覆盖图标按钮、状态按钮、
// 分段控件、工具条、急停与悬浮操作球等常见形态。
// 全部只画外观：点击、提交、二次确认由画布 eventBindings 或宿主组件负责。

/** 按钮底板：统一圆角与 1px 描边，fill 可以是参数引用（走 :fill 求值）。 */
const plate = (x, y, width, height, fill = 'accentColor', stroke = '', radius = 6) =>
  rect(x, y, width, height, fill, radius, stroke, stroke ? 1 : 0)

/** 加号图标：新增类按钮共用。 */
const plusIcon = (x, y, stroke = '#ffffff', size = 4.5) =>
  path(`M ${x - size} ${y} H ${x + size} M ${x} ${y - size} V ${y + size}`, 'none', stroke, 1.8)

/** 齿轮图标：设置类按钮共用。 */
const gearIcon = (cx, cy, stroke = 'textColor') =>
  `<circle cx="${cx}" cy="${cy}" r="5" ${paint('fill', 'none')} ${paint('stroke', stroke)} stroke-width="1.6"/>` +
  `<circle cx="${cx}" cy="${cy}" r="1.8" ${paint('fill', stroke)}/>` +
  path(`M ${cx} ${cy - 9} V ${cy - 7} M ${cx} ${cy + 7} V ${cy + 9} M ${cx - 9} ${cy} H ${cx - 7} M ${cx + 7} ${cy} H ${cx + 9}`, 'none', stroke, 1.6)

/** 图标按钮：正方形底板 + 单个加号，常用于表格行内新增。 */
function iconButton() {
  const size = 40
  return plate(1, 1, size - 2, size - 2) + plusIcon(size / 2, size / 2)
}

/** 图标文字按钮：左侧图标 + 右侧文字。 */
function iconTextButton() {
  const width = 128
  const height = 32
  return plate(1, 1, width - 2, height - 2) +
    plusIcon(26, 16) +
    label(78, 21, `{{label}}`, '#ffffff', 11)
}

/** 成功按钮：绿色实心，用于「启用 / 下发」这类正向动作。 */
function successButton() {
  const width = 96
  const height = 32
  return plate(1, 1, width - 2, height - 2, 'okColor') +
    label(width / 2, 21, `{{label}}`, '#ffffff', 11)
}

/** 警告按钮：橙色实心，用于「暂停 / 强置」这类需留意的动作。 */
function warningButton() {
  const width = 96
  const height = 32
  return plate(1, 1, width - 2, height - 2, 'warnColor') +
    // 感叹号：竖线 + 圆点，比单条横线更像「注意」。
    path('M 24 11 V 18', 'none', '#ffffff', 2) +
    `<circle cx="24" cy="22" r="1.3" ${paint('fill', '#ffffff')}/>` +
    label(62, 21, `{{label}}`, '#ffffff', 11)
}

/** 幽灵按钮：透明底 + 强调色描边，放在实心按钮旁边做次要动作。 */
function ghostButton() {
  const width = 96
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'none', 6, 'accentColor', 1.2) +
    label(width / 2, 21, `{{label}}`, 'accentColor', 11)
}

/** 链接按钮：只有文字和下划线，用于「查看全部」。 */
function linkButton() {
  const width = 96
  const height = 32
  return label(width / 2, 18, `{{label}}`, 'accentColor', 11) +
    line(width / 2 - 24, 23, width / 2 + 24, 23, 'accentColor', 1)
}

/** 圆形按钮：48×48 圆底 + 居中图标位。 */
function roundButton() {
  const size = 48
  return `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2 - 1}" ${paint('fill', 'accentColor')}/>` +
    path(`M ${size / 2 - 6} ${size / 2} H ${size / 2 + 6} M ${size / 2} ${size / 2 - 6} V ${size / 2 + 6}`, 'none', '#ffffff', 2)
}

/** 急停按钮：红色圆盘 + 白色环 + 文字，尺寸放大以区别于普通按钮。 */
function emergencyButton() {
  const size = 88
  return `<circle cx="44" cy="38" r="26" ${paint('fill', 'stopColor')}/>` +
    `<circle cx="44" cy="38" r="20" ${paint('fill', 'none')} ${paint('stroke', '#ffffff')} stroke-width="2"/>` +
    label(44, 43, `{{label}}`, '#ffffff', 11) +
    label(44, 78, `{{hint}}`, 'mutedColor', 9)
}

/** 双态按钮：开关状态决定底色与文字，适合「远程/就地」这类互斥动作。 */
function toggleButton() {
  const width = 112
  const height = 32
  // 参数名不能加引号：加引号会当成字符串字面量，底色渲染成非法值 "accentColor"。
  return rect(1, 1, width - 2, height - 2, "pressed ? accentColor : background", 6,
    "pressed ? accentColor : borderColor", 1) +
    `<circle cx="24" cy="16" r="4" ${paint('fill', "pressed ? '#ffffff' : mutedColor")}/>` +
    label(70, 21, `{{pressed ? onText : offText}}`, "pressed ? '#ffffff' : textColor", 11)
}

/** 分段按钮：三段等宽，当前段实心强调色。 */
function segmentedButton() {
  const width = 240
  const height = 34
  const segs = [[1, 1, 79], [80, 1, 80], [160, 1, 79]]
  const titles = ['seg1', 'seg2', 'seg3']
  return rect(1, 1, width - 2, height - 2, 'background', 6, 'borderColor', 1) +
    segs.map(([x, y, w], index) => {
      const n = index + 1
      const active = `active === ${n}`
      return `<rect v-if="${active}" x="${x}" y="${y}" width="${w}" height="${height - 2}" rx="5" ${paint('fill', 'accentColor')}/>` +
        label(x + w / 2, 22, `{{${titles[index]}}}`, `${active} ? '#ffffff' : textColor`, 10)
    }).join('') +
    line(80, 6, 80, height - 6, 'borderColor', 1) +
    line(160, 6, 160, height - 6, 'borderColor', 1)
}

/** 复选按钮：选中态实心底 + 白色对勾。 */
function checkboxButton() {
  const width = 132
  const height = 32
  return rect(1, 1, width - 2, height - 2, "checked ? accentColor : background", 6,
    "checked ? accentColor : borderColor", 1) +
    rect(14, 10, 12, 12, "checked ? '#ffffff' : 'none'", 2, "checked ? '#ffffff' : borderColor", 1) +
    `<path v-if="checked" d="M 17 16 l 2.4 2.4 l 4 -4.6" ${paint('fill', 'none')} ${paint('stroke', 'accentColor')} stroke-width="1.6"/>` +
    label(78, 21, `{{label}}`, "checked ? '#ffffff' : textColor", 11)
}

/** 加载中按钮：左侧转圈占位 + 文字，点击后由宿主切成该态。 */
function loadingButton() {
  const width = 128
  const height = 32
  // 模板不支持 stroke-dasharray：用三段圆弧拼出「转圈」的断口感。
  return plate(1, 1, width - 2, height - 2) +
    path('M 30 12 A 5 5 0 0 1 35 16', 'none', '#ffffff', 2) +
    path('M 33 19 A 5 5 0 0 1 27 20', 'none', '#ffffff', 2) +
    path('M 26 17 A 5 5 0 0 1 30 12', 'none', '#ffffff', 2) +
    label(82, 21, `{{label}}`, '#ffffff', 11)
}

/** 工具条：七枚图标按钮 + 两条分隔线，放在表格或图纸上方。
 *  每枚图标按自己的格子中心绘制（格子 x 起点 + 15），不能共用同一组坐标。 */
function toolBar() {
  const width = 320
  const height = 38
  // 三个功能组：编辑类 / 危险类 / 导入导出类，组间用竖线分开。
  const boxes = [16, 52, 88, 150, 186, 248, 284]
  const center = (index) => boxes[index] + 15
  const c0 = center(0), c1 = center(1), c2 = center(2), c3 = center(3)
  const c4 = center(4), c5 = center(5), c6 = center(6)
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    boxes.map(x =>
      `<rect x="${x}" y="6" width="30" height="26" rx="5" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="1"/>`
    ).join('') +
    // 列表：三横
    path(`M ${c0 - 7} 12 H ${c0 + 7} M ${c0 - 7} 19 H ${c0 + 7} M ${c0 - 7} 26 H ${c0 + 7}`, 'none', 'textColor', 1.6) +
    // 宫格：四个小方块
    rect(c1 - 8, 12, 7, 7, 'none', 1, 'textColor', 1.4) +
    rect(c1 + 1, 12, 7, 7, 'none', 1, 'textColor', 1.4) +
    rect(c1 - 8, 22, 7, 7, 'none', 1, 'textColor', 1.4) +
    rect(c1 + 1, 22, 7, 7, 'none', 1, 'textColor', 1.4) +
    // 加号
    path(`M ${c2 - 7} 19 H ${c2 + 7} M ${c2} 12 V 26`, 'none', 'accentColor', 1.8) +
    // 删除：桶身 + 桶盖
    path(`M ${c3 - 8} 14 H ${c3 + 8} M ${c3 - 5} 14 V 26 H ${c3 + 5} V 14 M ${c3 - 2} 11 H ${c3 + 2}`, 'none', 'stopColor', 1.5) +
    // 下载：下箭头 + 托盘
    path(`M ${c4} 12 V 22 M ${c4 - 5} 18 L ${c4} 23 L ${c4 + 5} 18 M ${c4 - 7} 26 H ${c4 + 7}`, 'none', 'textColor', 1.5) +
    // 上传：上箭头 + 托盘
    path(`M ${c5} 22 V 12 M ${c5 - 5} 16 L ${c5} 11 L ${c5 + 5} 16 M ${c5 - 7} 26 H ${c5 + 7}`, 'none', 'textColor', 1.5) +
    // 更多：三点
    `<circle cx="${c6 - 6}" cy="19" r="1.6" ${paint('fill', 'textColor')}/>` +
    `<circle cx="${c6}" cy="19" r="1.6" ${paint('fill', 'textColor')}/>` +
    `<circle cx="${c6 + 6}" cy="19" r="1.6" ${paint('fill', 'textColor')}/>` +
    line(126, 8, 126, 30, 'borderColor', 1) +
    line(224, 8, 224, 30, 'borderColor', 1)
}

/** 悬浮操作球：圆形实底 + 加号，固定在页面右下角。 */
function fabButton() {
  const size = 56
  return `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2 - 2}" ${paint('fill', 'accentColor')}/>` +
    `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2 - 7}" ${paint('fill', 'none')} ${paint('stroke', '#ffffff')} stroke-width="1.6"/>` +
    plusIcon(size / 2, size / 2, '#ffffff', 6)
}

/** 步进按钮：减号 / 读数 / 加号，用于设定值微调。 */
function stepperButton() {
  const width = 168
  const height = 34
  return rect(1, 1, 46, height - 2, 'background', 6, 'borderColor', 1) +
    path('M 16 17 H 32', 'none', 'textColor', 1.8) +
    rect(48, 1, 72, height - 2, 'background', 0, 'borderColor', 1) +
    label(84, 22, `{{value}}`, 'textColor', 12) +
    rect(121, 1, 46, height - 2, 'background', 6, 'borderColor', 1) +
    path('M 136 17 H 152 M 144 9 V 25', 'none', 'accentColor', 1.8)
}

/** 下拉按钮：主按钮 + 右侧展开箭头，点开是操作菜单。 */
function dropdownButton() {
  const width = 136
  const height = 32
  return plate(1, 1, width - 2, height - 2) +
    label(58, 21, `{{label}}`, '#ffffff', 11) +
    line(108, 8, 108, 24, '#ffffff', 1) +
    path('M 116 14 l 5 5 l 5 -5', 'none', '#ffffff', 1.6)
}

/** 复位按钮：描边 + 逆时针箭头图标，与实心按钮区分开。 */
function resetButton() {
  const width = 108
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'none', 6, 'borderColor', 1) +
    path('M 26 12 A 6 6 0 1 0 30 20', 'none', 'accentColor', 1.8) +
    path('M 26 8 V 12 H 30', 'none', 'accentColor', 1.8) +
    label(68, 21, `{{label}}`, 'textColor', 11)
}

/** 数量徽标按钮：文字 + 右上角计数气泡，用于「待办 / 报警」入口。 */
function badgeButton() {
  const width = 128
  const height = 36
  return rect(1, 1, width - 2, height - 2, 'background', 6, 'borderColor', 1) +
    label(60, 23, `{{label}}`, 'textColor', 11) +
    `<circle cx="104" cy="13" r="9" ${paint('fill', 'stopColor')}/>` +
    label(104, 17, `{{countText}}`, '#ffffff', 9)
}

const iconBtnProperties = [...common]
const iconTextProperties = [...common, text('label', '按钮文字', '新增设备')]
const successProperties = [...common, text('label', '按钮文字', '启用'), color('okColor', '按钮颜色', '#18a058')]
const warningProperties = [...common, text('label', '按钮文字', '暂停'), color('warnColor', '按钮颜色', '#e6a23c')]
const ghostProperties = [...common, text('label', '按钮文字', '取消')]
const linkProperties = [...common, text('label', '链接文字', '查看全部')]
const roundProperties = [...common]
const emergencyProperties = [
  ...common,
  text('label', '按钮文字', '急停'),
  text('hint', '说明文字', '按下后全停'),
  color('stopColor', '按钮颜色', '#e74c3c')
]
const toggleButtonProperties = [
  ...common,
  boolean('pressed', '按下状态', true),
  text('onText', '按下文字', '远程'),
  text('offText', '弹起文字', '就地')
]
const segmentedProperties = [
  ...common,
  text('seg1', '第一段', '自动'),
  text('seg2', '第二段', '手动'),
  text('seg3', '第三段', '检修'),
  number('active', '当前段序号', 1)
]
const checkboxButtonProperties = [...common, boolean('checked', '是否选中', true), text('label', '按钮文字', '包含已停用')]
const loadingProperties = [...common, text('label', '按钮文字', '下发中')]
// 工具条里的删除图标是唯一的危险色，单独给一个参数而不是硬编码。
const toolBarProperties = [...common, color('stopColor', '危险图标颜色', '#e74c3c')]
const fabProperties = [...common]
const stepperProperties = [...common, text('value', '当前值', '45.0')]
const dropdownButtonProperties = [...common, text('label', '按钮文字', '批量操作')]
const resetProperties = [...common, text('label', '按钮文字', '复位')]
const badgeProperties = [
  ...common,
  text('label', '按钮文字', '待处理报警'),
  text('countText', '计数', '3'),
  color('stopColor', '气泡颜色', '#e74c3c')
]

const button = (id, name, width, height, source, properties) =>
  createSymbol({ category: '按钮', id, name, width, height, source, properties })

export const BUTTON_WIDGET_CODES = {
  icon: 'button-icon',
  iconText: 'button-icon-text',
  success: 'button-success',
  warning: 'button-warning',
  ghost: 'button-ghost',
  link: 'button-link',
  round: 'button-round',
  emergency: 'button-emergency',
  toggle: 'button-toggle',
  segmented: 'button-segmented',
  checkbox: 'button-checkbox',
  loading: 'button-loading',
  toolBar: 'button-toolbar',
  fab: 'button-fab',
  stepper: 'button-stepper',
  dropdown: 'button-dropdown',
  reset: 'button-reset',
  badge: 'button-badge'
}

export const BUTTON_WIDGETS_PLUGIN = {
  id: 'button-widgets',
  symbols: [
    button(BUTTON_WIDGET_CODES.icon, '图标按钮', 40, 40, iconButton(), iconBtnProperties),
    button(BUTTON_WIDGET_CODES.iconText, '图标文字按钮', 128, 32, iconTextButton(), iconTextProperties),
    button(BUTTON_WIDGET_CODES.success, '成功按钮', 96, 32, successButton(), successProperties),
    button(BUTTON_WIDGET_CODES.warning, '警告按钮', 96, 32, warningButton(), warningProperties),
    button(BUTTON_WIDGET_CODES.ghost, '幽灵按钮', 96, 32, ghostButton(), ghostProperties),
    button(BUTTON_WIDGET_CODES.link, '链接按钮', 96, 32, linkButton(), linkProperties),
    button(BUTTON_WIDGET_CODES.round, '圆形按钮', 48, 48, roundButton(), roundProperties),
    button(BUTTON_WIDGET_CODES.emergency, '急停按钮', 88, 88, emergencyButton(), emergencyProperties),
    button(BUTTON_WIDGET_CODES.toggle, '双态按钮', 112, 32, toggleButton(), toggleButtonProperties),
    button(BUTTON_WIDGET_CODES.segmented, '分段按钮', 240, 34, segmentedButton(), segmentedProperties),
    button(BUTTON_WIDGET_CODES.checkbox, '复选按钮', 132, 32, checkboxButton(), checkboxButtonProperties),
    button(BUTTON_WIDGET_CODES.loading, '加载按钮', 128, 32, loadingButton(), loadingProperties),
    button(BUTTON_WIDGET_CODES.toolBar, '按钮工具条', 320, 38, toolBar(), toolBarProperties),
    button(BUTTON_WIDGET_CODES.fab, '悬浮操作球', 56, 56, fabButton(), fabProperties),
    button(BUTTON_WIDGET_CODES.stepper, '步进按钮', 168, 34, stepperButton(), stepperProperties),
    button(BUTTON_WIDGET_CODES.dropdown, '下拉按钮', 136, 32, dropdownButton(), dropdownButtonProperties),
    button(BUTTON_WIDGET_CODES.reset, '复位按钮', 108, 32, resetButton(), resetProperties),
    button(BUTTON_WIDGET_CODES.badge, '计数按钮', 128, 36, badgeButton(), badgeProperties)
  ]
}
