import {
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

// 报警图元族：提示条、报警铃、报警列表、报警表格、确认卡、等级灯柱、统计格、
// 时段趋势、详情卡、报警弹窗、声音提示、搁置卡、联锁动作卡与报警时间线。
// 全部是纯模板几何：等级配色、条目文案与趋势柱高由参数求值；
// 确认、静音、搁置、跳转与声音播放交给 eventBindings 或宿主，模板不发请求也不设定时器。

/** 四级默认色：紧急 / 重要 / 一般 / 提示，灯柱与统计格共用同一组。 */
const EMERGENCY = '#e74c3c'
const MAJOR = '#e6a23c'
const MINOR = '#e9c46a'
const NOTICE = '#2f7cf6'

/** 顶部提示条：左侧等级色块 + 图标 + 内容 + 时间 + 关闭叉。 */
function alarmBar() {
  const width = 400
  const height = 36
  return rect(0, 0, width, height, 'background', 6, 'borderColor', 1) +
    rect(0, 0, 6, height, 'levelColor', 3) +
    `<circle cx="30" cy="18" r="9" ${paint('fill', 'levelColor')}/>` +
    label(30, 23, '!', '#ffffff', 12) +
    label(160, 23, `{{message}}`, 'textColor', 11) +
    label(312, 23, `{{time}}`, 'mutedColor', 10) +
    path('M 376 13 l 10 10 M 386 13 l -10 10', 'none', 'mutedColor', 1.5)
}

/** 报警铃：铃身 + 铃舌 + 右上未读角标，角标数字由 count 求值。 */
function alarmBell() {
  const width = 64
  const height = 72
  return path('M 18 44 V 32 A 14 14 0 0 1 46 32 V 44 L 50 49 H 14 Z', 'accentColor') +
    `<circle cx="32" cy="52" r="3" ${paint('fill', 'accentColor')}/>` +
    `<circle cx="48" cy="16" r="11" ${paint('fill', 'levelColor')}/>` +
    label(48, 20, `{{count}}`, '#ffffff', 9) +
    label(32, 66, `{{label}}`, 'mutedColor', 9)
}

/** 报警列表：四行「等级点 + 描述 + 时间」，行间一条细分隔线。 */
function alarmList() {
  const width = 340
  const height = 160
  const rows = [8, 46, 84, 122]
  return rect(0, 0, width, height, 'background', 8, 'borderColor', 1) +
    rows.map((y, index) => {
      const n = index + 1
      return (index ? line(8, y - 2, width - 8, y - 2, 'borderColor', 1) : '') +
        `<circle cx="20" cy="${y + 18}" r="4" ${paint('fill', `level${n}`)}/>` +
        label(160, y + 22, `{{item${n}}}`, 'textColor', 10) +
        label(300, y + 22, `{{time${n}}}`, 'mutedColor', 9)
    }).join('')
}

/** 报警表格：表头 + 四行「时间 / 点位 / 描述 / 状态」，已确认行状态转强调色。 */
function alarmTable() {
  const width = 400
  const height = 180
  const rows = [50, 84, 118, 152]
  return rect(0, 0, width, height, 'background', 8, 'borderColor', 1) +
    rect(0, 0, width, 28, '#f5f7fa', 8) +
    label(46, 19, '时间', 'mutedColor', 10) +
    label(126, 19, '点位', 'mutedColor', 10) +
    label(250, 19, '描述', 'mutedColor', 10) +
    label(356, 19, '状态', 'mutedColor', 10) +
    rows.map((y, index) => {
      const n = index + 1
      return label(46, y, `{{time${n}}}`, 'mutedColor', 9) +
        label(126, y, `{{point${n}}}`, 'textColor', 9) +
        label(250, y, `{{text${n}}}`, 'textColor', 9) +
        label(356, y, `{{state${n}}}`, `state${n} === '已确认' ? accentColor : (state${n} === '已恢复' ? okColor : levelColor)`, 9) +
        line(8, y + 10, width - 8, y + 10, 'borderColor', 1)
    }).join('')
}

/** 报警确认卡：等级色条 + 内容 + 两行处理信息 + 取消/确认。 */
function ackCard() {
  const width = 320
  const height = 150
  return rect(0, 0, width, height, 'background', 8, 'borderColor', 1) +
    rect(0, 0, 6, height, 'levelColor', 3) +
    label(160, 26, `{{title}}`, 'textColor', 12) +
    label(160, 50, `{{message}}`, 'mutedColor', 10) +
    label(96, 82, `{{field1}}`, 'mutedColor', 10) +
    label(200, 82, `{{value1}}`, 'textColor', 10) +
    label(96, 104, `{{field2}}`, 'mutedColor', 10) +
    label(200, 104, `{{value2}}`, 'textColor', 10) +
    rect(196, 116, 52, 24, 'none', 5, 'borderColor', 1) +
    label(222, 132, `{{cancelText}}`, 'textColor', 10) +
    rect(256, 116, 52, 24, 'accentColor', 5) +
    label(282, 132, `{{confirmText}}`, '#ffffff', 10)
}

/** 报警等级灯柱：四段竖排灯，`level` 决定亮到第几段，序号与名称常驻。 */
function levelLight() {
  const width = 132
  const height = 200
  const rows = [[32, 1, '紧急', EMERGENCY], [74, 2, '重要', MAJOR], [116, 3, '一般', MINOR], [158, 4, '提示', NOTICE]]
  return rows.map(([cy, n, name, hue]) =>
    `<circle cx="34" cy="${cy}" r="14" ${paint('fill', `level >= ${n} ? '${hue}' : '#eef0f3'`)} ${paint('stroke', `level >= ${n} ? '${hue}' : '#dcdfe6'`)} stroke-width="2"/>` +
    label(34, cy + 4, `${n}`, `level >= ${n} ? '#ffffff' : mutedColor`, 10) +
    label(96, cy + 4, name, `level >= ${n} ? textColor : mutedColor`, 10)
  ).join('')
}

/** 报警统计格：四格「计数 + 等级名」，竖分隔线不与文字相交。 */
function alarmStats() {
  const width = 360
  const height = 90
  const cells = [45, 135, 225, 315]
  return rect(0, 0, width, height, 'background', 8, 'borderColor', 1) +
    cells.map((cx, index) => {
      const n = index + 1
      return (index ? line(cx - 45, 16, cx - 45, height - 16, 'borderColor', 1) : '') +
        label(cx, 42, `{{count${n}}}`, `level${n}`, 20) +
        label(cx, 68, `{{label${n}}}`, 'mutedColor', 10)
    }).join('')
}

/** 报警时段趋势：六根柱，柱高 = 90px × 归一化频次，轴标签与说明常驻。 */
function alarmTrend() {
  const width = 340
  const height = 180
  const base = 140
  const scale = 90
  const xs = [26, 78, 130, 182, 234, 286]
  const ratio = (n) => `${scale} * Max(0, Min(100, v${n})) / 100`
  return rect(0, 0, width, height, 'background', 8, 'borderColor', 1) +
    label(170, 22, `{{title}}`, 'textColor', 11) +
    line(20, base, width - 20, base, 'borderColor', 1) +
    xs.map((x, index) => {
      const n = index + 1
      return `<rect x="${x}" :y="${base} - ${ratio(n)}" width="26" :height="${ratio(n)}" rx="3" ${paint('fill', 'accentColor')}/>` +
        label(x + 13, base + 18, `{{t${n}}}`, 'mutedColor', 9)
    }).join('') +
    label(width / 2, base + 34, `{{hint}}`, 'mutedColor', 8)
}

/** 报警详情：标题条 + 等级胶囊 + 四行「字段 / 值」，底部一行来源说明。 */
function alarmDetail() {
  const width = 320
  const height = 200
  const rows = [72, 100, 128, 156]
  return rect(0, 0, width, height, 'background', 10, 'borderColor', 1) +
    rect(0, 0, width, 40, '#f8fafc', 9) +
    label(150, 26, `{{title}}`, 'textColor', 12) +
    rect(238, 14, 62, 20, 'levelColor', 10) +
    label(269, 28, `{{levelText}}`, '#ffffff', 9) +
    rows.map((y, index) => {
      const n = index + 1
      return label(84, y, `{{field${n}}}`, 'mutedColor', 10) +
        label(214, y, `{{value${n}}}`, 'textColor', 10) +
        line(16, y + 12, width - 16, y + 12, 'borderColor', 1)
    }).join('') +
    label(width / 2, 186, `{{hint}}`, 'mutedColor', 9)
}

/** 报警弹窗：模态框，等级图标 + 内容 + 详情块 + 「静音 / 确认」两个动作。 */
function alarmDialog() {
  const width = 340
  const height = 220
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    rect(1, 1, width - 2, 44, '#fdf3f3', 9) +
    `<circle cx="34" cy="23" r="11" ${paint('fill', 'levelColor')}/>` +
    label(34, 28, '!', '#ffffff', 12) +
    label(196, 29, `{{title}}`, 'textColor', 13) +
    path('M 306 18 l 10 10 M 316 18 l -10 10', 'none', 'mutedColor', 1.5) +
    label(170, 74, `{{message}}`, 'textColor', 11) +
    rect(24, 92, 292, 56, '#fbfcfe', 6, 'borderColor', 1) +
    label(170, 114, `{{point}}`, 'textColor', 10) +
    label(170, 136, `{{detail}}`, 'mutedColor', 9) +
    rect(120, 168, 90, 26, 'none', 5, 'borderColor', 1) +
    label(165, 185, `{{muteText}}`, 'textColor', 10) +
    rect(222, 168, 94, 26, 'accentColor', 5) +
    label(269, 185, `{{confirmText}}`, '#ffffff', 10)
}

/** 报警声音：喇叭 + 两段声波 + 状态文字 + 静音按钮。 */
function alarmSound() {
  const width = 200
  const height = 80
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    path('M 24 34 H 36 L 50 22 V 58 L 36 46 H 24 Z', 'levelColor') +
    path('M 58 30 A 14 14 0 0 1 58 50', 'none', 'levelColor', 2) +
    path('M 66 24 A 22 22 0 0 1 66 56', 'none', 'levelColor', 2) +
    label(128, 32, `{{title}}`, 'textColor', 11) +
    label(128, 52, `{{stateText}}`, 'mutedColor', 9) +
    rect(140, 58, 50, 16, 'accentColor', 8) +
    label(165, 70, `{{muteText}}`, '#ffffff', 9)
}

/** 报警搁置卡：搁置人与时长 + 一个「恢复」按钮。 */
function shelveCard() {
  const width = 300
  const height = 120
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    rect(1, 1, 6, height - 2, 'levelColor', 3) +
    label(150, 28, `{{title}}`, 'textColor', 12) +
    label(100, 56, `{{field1}}`, 'mutedColor', 10) +
    label(212, 56, `{{value1}}`, 'textColor', 10) +
    label(100, 80, `{{field2}}`, 'mutedColor', 10) +
    label(212, 80, `{{value2}}`, 'textColor', 10) +
    rect(190, 88, 96, 20, 'accentColor', 5) +
    label(238, 102, `{{restoreText}}`, '#ffffff', 10)
}

/** 报警联锁卡：左「触发条件」→ 箭头 → 右「执行动作」，两栏等宽。 */
function linkageCard() {
  const width = 320
  const height = 160
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    label(160, 26, `{{title}}`, 'textColor', 12) +
    rect(20, 46, 118, 90, '#fdf3f3', 6, 'borderColor', 1) +
    label(79, 66, `{{fromTitle}}`, 'mutedColor', 10) +
    label(79, 90, `{{fromValue}}`, 'textColor', 11) +
    label(79, 114, `{{fromNote}}`, 'mutedColor', 9) +
    path('M 146 92 H 170 M 164 86 L 172 92 L 164 98', 'none', 'accentColor', 2) +
    rect(182, 46, 118, 90, '#eef7f0', 6, 'borderColor', 1) +
    label(241, 66, `{{toTitle}}`, 'mutedColor', 10) +
    label(241, 90, `{{toValue}}`, 'textColor', 11) +
    label(241, 114, `{{toNote}}`, 'mutedColor', 9)
}

/** 报警时间线：一条竖轴 + 四个节点，节点颜色按各自等级。 */
function timeline() {
  const width = 320
  const height = 200
  const nodes = [30, 74, 118, 162]
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    line(36, 16, 36, 184, 'borderColor', 2) +
    nodes.map((cy, index) => {
      const n = index + 1
      return `<circle cx="36" cy="${cy}" r="6" ${paint('fill', `level${n}`)}/>` +
        label(190, cy + 4, `{{item${n}}}`, 'textColor', 10) +
        label(284, cy + 4, `{{time${n}}}`, 'mutedColor', 9)
    }).join('')
}

const barProperties = [
  ...common,
  text('message', '报警内容', '2# 泵出口压力越上限'),
  text('time', '发生时间', '10:05'),
  color('levelColor', '等级颜色', EMERGENCY)
]
const bellProperties = [
  ...common,
  number('count', '未读数', 3),
  text('label', '铃下文字', '报警'),
  color('levelColor', '角标颜色', EMERGENCY)
]
const listProperties = [
  ...common,
  color('level1', '等级色一', EMERGENCY),
  color('level2', '等级色二', MAJOR),
  color('level3', '等级色三', MINOR),
  color('level4', '等级色四', NOTICE),
  text('item1', '条目一', '出口压力越上限'),
  text('item2', '条目二', '液位低于下限'),
  text('item3', '条目三', '加药泵未反馈'),
  text('item4', '条目四', '通讯短时中断'),
  text('time1', '时间一', '10:05'),
  text('time2', '时间二', '09:48'),
  text('time3', '时间三', '09:12'),
  text('time4', '时间四', '08:57')
]
const tableProperties = [
  ...common,
  color('levelColor', '未确认色', EMERGENCY),
  color('okColor', '已恢复色', '#18a058'),
  text('time1', '时间一', '10:05'),
  text('time2', '时间二', '09:48'),
  text('time3', '时间三', '09:12'),
  text('time4', '时间四', '08:57'),
  text('point1', '点位一', '2# 泵出口'),
  text('point2', '点位二', '清水池'),
  text('point3', '点位三', '加药间'),
  text('point4', '点位四', '网关'),
  text('text1', '描述一', '压力越上限'),
  text('text2', '描述二', '液位越下限'),
  text('text3', '描述三', '泵无反馈'),
  text('text4', '描述四', '通讯中断'),
  text('state1', '状态一', '未确认'),
  text('state2', '状态二', '已确认'),
  text('state3', '状态三', '未确认'),
  text('state4', '状态四', '已恢复')
]
const ackProperties = [
  ...common,
  text('title', '标题', '确认本条报警'),
  text('message', '报警内容', '2# 泵出口压力越上限'),
  text('field1', '字段一', '处理人'),
  text('value1', '值一', '张工'),
  text('field2', '字段二', '确认方式'),
  text('value2', '值二', '现场核实'),
  text('cancelText', '次按钮', '稍后'),
  text('confirmText', '主按钮', '确认'),
  color('levelColor', '等级颜色', EMERGENCY)
]
const levelProperties = [
  ...common,
  number('level', '点亮段数', 2)
]
const statsProperties = [
  ...common,
  color('level1', '紧急色', EMERGENCY),
  color('level2', '重要色', MAJOR),
  color('level3', '一般色', MINOR),
  color('level4', '提示色', NOTICE),
  text('count1', '紧急数', '2'),
  text('count2', '重要数', '5'),
  text('count3', '一般数', '8'),
  text('count4', '提示数', '3'),
  text('label1', '紧急名', '紧急'),
  text('label2', '重要名', '重要'),
  text('label3', '一般名', '一般'),
  text('label4', '提示名', '提示')
]
const trendProperties = [
  ...common,
  text('title', '标题', '一班报警频次'),
  text('hint', '底部说明', '按小时统计，共 6 段'),
  text('t1', '刻度一', '00'),
  text('t2', '刻度二', '04'),
  text('t3', '刻度三', '08'),
  text('t4', '刻度四', '12'),
  text('t5', '刻度五', '16'),
  text('t6', '刻度六', '20'),
  number('v1', '数值一', 20),
  number('v2', '数值二', 35),
  number('v3', '数值三', 80),
  number('v4', '数值四', 55),
  number('v5', '数值五', 30),
  number('v6', '数值六', 15)
]
const detailProperties = [
  ...common,
  text('title', '标题', '报警详情'),
  text('levelText', '等级文字', '紧急'),
  text('field1', '字段一', '触发值'),
  text('field2', '字段二', '上限'),
  text('field3', '字段三', '持续'),
  text('field4', '字段四', '次数'),
  text('value1', '值一', '0.86 MPa'),
  text('value2', '值二', '0.75 MPa'),
  text('value3', '值三', '2 分 10 秒'),
  text('value4', '值四', '3 次'),
  text('hint', '底部说明', '来源：示例 1# 泵站 · 采样 1 s'),
  color('levelColor', '等级颜色', EMERGENCY)
]
const dialogProperties = [
  ...common,
  text('title', '标题', '出口压力报警'),
  text('message', '正文', '2# 泵出口压力超过上限'),
  text('point', '点位行', '点位：2# 泵出口压力'),
  text('detail', '详情行', '当前 0.86 MPa，上限 0.75 MPa'),
  text('muteText', '次按钮', '静音 10 分钟'),
  text('confirmText', '主按钮', '立即处理'),
  color('levelColor', '等级颜色', EMERGENCY)
]
const soundProperties = [
  ...common,
  text('title', '标题', '声音提醒'),
  text('stateText', '状态文字', '循环播放中'),
  text('muteText', '按钮文字', '静音'),
  color('levelColor', '喇叭颜色', EMERGENCY)
]
const shelveProperties = [
  ...common,
  text('title', '本条报警已搁置'),
  text('field1', '字段一', '搁置人'),
  text('value1', '值一', '张工'),
  text('field2', '字段二', '剩余时长'),
  text('value2', '值二', '18 分钟'),
  text('restoreText', '按钮文字', '恢复提醒'),
  color('levelColor', '等级颜色', MAJOR)
]
const linkageProperties = [
  ...common,
  text('title', '标题', '报警联锁动作'),
  text('fromTitle', '左栏标题', '触发条件'),
  text('fromValue', '左栏主值', '液位低于 20%'),
  text('fromNote', '左栏说明', '持续 5 秒后触发'),
  text('toTitle', '右栏标题', '执行动作'),
  text('toValue', '右栏主值', '停补水泵'),
  text('toNote', '右栏说明', '已下发至示例 PLC')
]
const timelineProperties = [
  ...common,
  color('level1', '等级色一', EMERGENCY),
  color('level2', '等级色二', MAJOR),
  color('level3', '等级色三', MINOR),
  color('level4', '等级色四', NOTICE),
  text('item1', '事件一', '出口压力越上限'),
  text('item2', '事件二', '已确认并处理'),
  text('item3', '事件三', '压力恢复正常'),
  text('item4', '事件四', '本条报警关闭'),
  text('time1', '时间一', '10:05'),
  text('time2', '时间二', '10:12'),
  text('time3', '时间三', '10:20'),
  text('time4', '时间四', '10:31')
]

const alarm = (id, name, width, height, source, properties) =>
  createSymbol({ category: '报警', id, name, width, height, source, properties })

export const ALARM_WIDGET_CODES = {
  bar: 'alarm-bar',
  bell: 'alarm-bell',
  list: 'alarm-list',
  table: 'alarm-table',
  ackCard: 'alarm-ack-card',
  levelLight: 'alarm-level-light',
  stats: 'alarm-stats',
  trend: 'alarm-trend',
  detail: 'alarm-detail',
  dialog: 'alarm-dialog',
  sound: 'alarm-sound',
  shelve: 'alarm-shelve',
  linkage: 'alarm-linkage',
  timeline: 'alarm-timeline'
}

export const ALARM_WIDGETS_PLUGIN = {
  id: 'alarm-widgets',
  symbols: [
    alarm(ALARM_WIDGET_CODES.bar, '报警提示条', 400, 36, alarmBar(), barProperties),
    alarm(ALARM_WIDGET_CODES.bell, '报警铃', 64, 72, alarmBell(), bellProperties),
    alarm(ALARM_WIDGET_CODES.list, '报警列表', 340, 160, alarmList(), listProperties),
    alarm(ALARM_WIDGET_CODES.table, '报警表格', 400, 180, alarmTable(), tableProperties),
    alarm(ALARM_WIDGET_CODES.ackCard, '报警确认卡', 320, 150, ackCard(), ackProperties),
    alarm(ALARM_WIDGET_CODES.levelLight, '报警等级灯柱', 132, 200, levelLight(), levelProperties),
    alarm(ALARM_WIDGET_CODES.stats, '报警统计格', 360, 90, alarmStats(), statsProperties),
    alarm(ALARM_WIDGET_CODES.trend, '报警时段趋势', 340, 180, alarmTrend(), trendProperties),
    alarm(ALARM_WIDGET_CODES.detail, '报警详情卡', 320, 200, alarmDetail(), detailProperties),
    alarm(ALARM_WIDGET_CODES.dialog, '报警弹窗', 340, 220, alarmDialog(), dialogProperties),
    alarm(ALARM_WIDGET_CODES.sound, '报警声音提示', 200, 80, alarmSound(), soundProperties),
    alarm(ALARM_WIDGET_CODES.shelve, '报警搁置卡', 300, 120, shelveCard(), shelveProperties),
    alarm(ALARM_WIDGET_CODES.linkage, '报警联锁卡', 320, 160, linkageCard(), linkageProperties),
    alarm(ALARM_WIDGET_CODES.timeline, '报警时间线', 320, 200, timeline(), timelineProperties)
  ]
}
