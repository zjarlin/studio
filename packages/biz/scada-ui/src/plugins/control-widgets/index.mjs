import {
  boolean,
  color,
  common,
  createSymbol,
  dot,
  label,
  line,
  number,
  paint,
  path,
  rect,
  text
} from '../widget-kit.mjs'

// 基础控件图元族：按钮、开关、指示灯、数值、趋势、报警与弹窗。
// 全部是纯模板几何，点击/提交/取数交给画布 eventBindings 或宿主组件。

/** 按钮组通用尺寸：三枚按钮等宽排布，留 1px 外框。 */
const button = (x, y, width, height, fill, border = fill) =>
  rect(x, y, width, height, fill, 6, border, 1)

function primaryButton() {
  const width = 96
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'accentColor', 6) +
    label(width / 2, 21, `{{label}}`, '#ffffff', 12)
}

function dangerButton() {
  const width = 96
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'stateColor', 6) +
    label(width / 2, 21, `{{label}}`, '#ffffff', 12)
}

function buttonGroup() {
  const width = 220
  const height = 36
  return button(1, 6, 68, 24, 'accentColor') +
    label(35, 22, `{{primaryText}}`, '#ffffff', 11) +
    button(77, 6, 68, 24, 'background', 'borderColor') +
    label(111, 22, `{{secondaryText}}`, 'textColor', 11) +
    button(153, 6, 66, 24, 'background', 'borderColor') +
    label(186, 22, `{{resetText}}`, 'textColor', 11)
}

function toggleSwitch() {
  const width = 140
  const height = 40
  return label(38, 25, `{{switchOn ? onText : offText}}`, 'textColor', 11) +
    rect(72, 10, 58, 20, "switchOn ? accentColor : '#dcdfe6'", 10) +
    `<circle :cx="switchOn ? 116 : 86" cy="20" r="8" fill="#ffffff"/>`
}

function knob() {
  const width = 120
  const height = 120
  return `<circle cx="60" cy="52" r="34" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
    line(24, 52, 30, 52, 'borderColor', 2) +
    line(90, 52, 96, 52, 'borderColor', 2) +
    line(60, 80, 60, 86, 'borderColor', 2) +
    line(60, 52, 60, 28, 'accentColor', 3) +
    `<circle cx="60" cy="52" r="4" ${paint('fill', 'textColor')}/>` +
    label(60, 104, `{{label}}`, 'mutedColor', 11)
}

function indicatorLight() {
  const width = 88
  const height = 88
  return `<circle cx="44" cy="36" r="20" ${paint('fill', "lit ? lightColor : '#eef0f3'")} ${paint('stroke', "lit ? lightColor : '#c8c9cc'")} stroke-width="3"/>` +
    `<circle cx="44" cy="36" r="12" ${paint('fill', "lit ? '#ffffff' : '#c8c9cc'")}/>` +
    label(44, 72, `{{label}}`, 'textColor', 11)
}

function lightBank() {
  const width = 240
  const height = 48
  const items = [[24, 58, 1], [104, 138, 2], [184, 218, 3]]
  return items.map(([cx, tx, n], index) =>
    (index === 0 ? '' : line(cx - 28, 12, cx - 28, 36, '#f0f1f5')) +
    dot(cx, 24, `stateColor${n}`, 6) +
    label(tx, 28, `{{state${n}}}`, 'textColor', 10)
  ).join('')
}

function valueDisplay() {
  const width = 160
  const height = 72
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    label(width / 2, 14, `{{title}}`, 'mutedColor', 10) +
    label(width / 2, 42, `{{valueText}}`, 'textColor', 24) +
    label(width / 2, 62, `{{unit}}`, 'mutedColor', 11)
}

function sparkline() {
  const width = 220
  const height = 80
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    label(110, 14, `{{title}}`, 'mutedColor', 10) +
    path('M 16 58 L 54 46 L 92 52 L 130 34 L 168 40 L 204 26', 'none', 'accentColor', 2) +
    label(198, 70, `{{valueText}}`, 'textColor', 10)
}

function barChart() {
  const width = 220
  const height = 80
  const bars = [20, 52, 84, 116, 148]
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    label(110, 14, `{{title}}`, 'mutedColor', 10) +
    line(16, 62, 204, 62, '#e4e7ed') +
    bars.map((x, index) => {
      const n = index + 1
      return `<rect :x="${x}" :y="62 - bar${n}" width="18" :height="bar${n}" rx="2" ${paint('fill', 'accentColor')}/>`
    }).join('') +
    label(196, 74, `{{rangeText}}`, 'mutedColor', 9)
}

function alarmBadge() {
  const width = 110
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'levelColor', 15) +
    dot(26, 16, '#ffffff', 3) +
    label(62, 21, `{{text}}`, '#ffffff', 11)
}

function alarmBanner() {
  const width = 360
  const height = 48
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    rect(1, 1, 6, height - 2, 'levelColor', 3) +
    dot(30, 24, 'levelColor', 5) +
    label(96, 29, `{{text}}`, 'textColor', 11) +
    label(268, 29, `{{time}}`, 'mutedColor', 10) +
    label(330, 29, `{{action}}`, 'levelColor', 10)
}

function dialog() {
  const width = 320
  const height = 200
  // 隐藏态保留一张不可见的卡面：模板整体求值为空会被内核判为失败并回退静态 parts，
  // 结果反而是「隐藏的弹窗又画出来」。这里用 fill/stroke 都是 none 的占位矩形兜住。
  return `<rect v-if="!visible" x="0" y="0" width="${width}" height="${height}" fill="none" stroke="none"/>` +
    `<g v-if="visible">` +
    rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    rect(1, 1, width - 2, 40, '#f8fafc', 9) +
    label(width / 2, 26, `{{title}}`, 'textColor', 14) +
    path('M 292 16 l 8 8 M 300 16 l -8 8', 'none', 'mutedColor', 1.5) +
    label(width / 2, 92, `{{message}}`, 'textColor', 11) +
    label(width / 2, 116, `{{hint}}`, 'mutedColor', 10) +
    rect(152, 158, 64, 24, 'none', 5, 'borderColor', 1) +
    label(184, 174, `{{cancelText}}`, 'textColor', 10) +
    rect(224, 158, 64, 24, 'accentColor', 5) +
    label(256, 174, `{{confirmText}}`, '#ffffff', 10) +
    `</g>`
}

function tabs() {
  const width = 320
  const height = 44
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    rect(8, 7, 96, 28, 'accentColor', 6) +
    label(56, 26, `{{tab1}}`, '#ffffff', 11) +
    label(168, 26, `{{tab2}}`, 'textColor', 11) +
    label(264, 26, `{{tab3}}`, 'mutedColor', 11)
}

const primaryProperties = [
  ...common,
  text('label', '按钮文字', '启动')
]
const dangerProperties = [
  ...common,
  text('label', '按钮文字', '停止'),
  color('stateColor', '按钮颜色', '#e74c3c')
]
const groupProperties = [
  ...common,
  text('primaryText', '主按钮', '启动'),
  text('secondaryText', '次按钮', '停止'),
  text('resetText', '复位按钮', '复位')
]
const toggleProperties = [
  ...common,
  boolean('switchOn', '开关状态', false),
  text('onText', '开启文字', '运行中'),
  text('offText', '关闭文字', '已停止')
]
const knobProperties = [
  ...common,
  text('label', '说明文字', '频率设定')
]
const lightProperties = [
  ...common,
  boolean('lit', '是否点亮', true),
  color('lightColor', '灯光颜色', '#18a058'),
  text('label', '说明文字', '运行')
]
const bankProperties = [
  ...common,
  text('state1', '状态一', '运行'),
  color('stateColor1', '颜色一', '#18a058'),
  text('state2', '状态二', '停止'),
  color('stateColor2', '颜色二', '#909399'),
  text('state3', '状态三', '故障'),
  color('stateColor3', '颜色三', '#e74c3c')
]
const valueProperties = [
  ...common,
  text('title', '标题', '出口压力'),
  text('valueText', '数值', '0.72'),
  text('unit', '单位', 'MPa')
]
const sparkProperties = [
  ...common,
  text('title', '标题', '压力趋势'),
  text('valueText', '读数值', '0.72')
]
const barProperties = [
  ...common,
  text('title', '标题', '日处理量'),
  number('bar1', '柱一高度', 24),
  number('bar2', '柱二高度', 38),
  number('bar3', '柱三高度', 30),
  number('bar4', '柱四高度', 46),
  number('bar5', '柱五高度', 34),
  text('rangeText', '范围说明', '近 5 日')
]
const badgeProperties = [
  ...common,
  text('text', '徽标文字', '重要报警'),
  color('levelColor', '级别颜色', '#e74c3c')
]
const bannerProperties = [
  ...common,
  text('text', '报警内容', '密封温度超过上限'),
  text('time', '发生时间', '10:05'),
  text('action', '右侧操作', '查看'),
  color('levelColor', '级别颜色', '#e74c3c')
]
const dialogProperties = [
  ...common,
  boolean('visible', '是否显示', true),
  text('title', '标题', '操作确认'),
  text('message', '正文', '确认要停止 1# 示例设备吗？'),
  text('hint', '辅助说明', '停止后需人工确认才能重新启动。'),
  text('cancelText', '取消按钮', '取消'),
  text('confirmText', '确认按钮', '确定')
]
const tabsProperties = [
  ...common,
  text('tab1', '页签一', '实时'),
  text('tab2', '页签二', '趋势'),
  text('tab3', '页签三', '报警')
]

const control = (category, id, name, width, height, source, properties) =>
  createSymbol({ category, id, name, width, height, source, properties })

export const CONTROL_WIDGET_CODES = {
  primaryButton: 'control-button-primary',
  dangerButton: 'control-button-danger',
  buttonGroup: 'control-button-group',
  toggleSwitch: 'control-toggle-switch',
  knob: 'control-knob',
  indicatorLight: 'control-indicator-light',
  lightBank: 'control-light-bank',
  valueDisplay: 'control-value-display',
  sparkline: 'control-sparkline',
  barChart: 'control-bar-chart',
  alarmBadge: 'control-alarm-badge',
  alarmBanner: 'control-alarm-banner',
  dialog: 'control-dialog',
  tabs: 'control-tabs'
}

export const CONTROL_WIDGETS_PLUGIN = {
  id: 'control-widgets',
  symbols: [
    control('按钮', CONTROL_WIDGET_CODES.primaryButton, '主按钮', 96, 32, primaryButton(), primaryProperties),
    control('按钮', CONTROL_WIDGET_CODES.dangerButton, '危险按钮', 96, 32, dangerButton(), dangerProperties),
    control('按钮', CONTROL_WIDGET_CODES.buttonGroup, '按钮组', 220, 36, buttonGroup(), groupProperties),
    control('开关·旋钮', CONTROL_WIDGET_CODES.toggleSwitch, '拨动开关', 140, 40, toggleSwitch(), toggleProperties),
    control('开关·旋钮', CONTROL_WIDGET_CODES.knob, '旋钮', 120, 120, knob(), knobProperties),
    control('指示灯', CONTROL_WIDGET_CODES.indicatorLight, '指示灯', 88, 88, indicatorLight(), lightProperties),
    control('指示灯', CONTROL_WIDGET_CODES.lightBank, '灯板', 240, 48, lightBank(), bankProperties),
    control('仪表·数值', CONTROL_WIDGET_CODES.valueDisplay, '数值显示', 160, 72, valueDisplay(), valueProperties),
    control('趋势·图表', CONTROL_WIDGET_CODES.sparkline, '迷你趋势', 220, 80, sparkline(), sparkProperties),
    control('趋势·图表', CONTROL_WIDGET_CODES.barChart, '迷你柱状图', 220, 80, barChart(), barProperties),
    control('报警', CONTROL_WIDGET_CODES.alarmBadge, '报警徽标', 110, 32, alarmBadge(), badgeProperties),
    control('报警', CONTROL_WIDGET_CODES.alarmBanner, '报警横幅', 360, 48, alarmBanner(), bannerProperties),
    control('弹窗', CONTROL_WIDGET_CODES.dialog, '确认弹窗', 320, 200, dialog(), dialogProperties),
    control('导航', CONTROL_WIDGET_CODES.tabs, '页签栏', 320, 44, tabs(), tabsProperties)
  ]
}
