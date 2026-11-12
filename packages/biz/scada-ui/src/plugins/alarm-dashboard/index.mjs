import { renderSymbolTemplate } from '../../../../../common/canvas-kernel/src/template/symbol-template.mjs'

// 同一份声明生成属性表、模板默认值和静态零件，避免预览与画布配色分叉。
const property = (key, label, kind, value) => ({ key, label, kind, default: value })
const color = (key, label, value) => property(key, label, 'color', value)
const number = (key, label, value) => property(key, label, 'number', value)
const text = (key, label, value) => property(key, label, 'text', value)
const shared = [
  color('textColor', '面板文字', '#303133'),
  color('borderColor', '分隔线', '#e4e7ed'),
  color('accentColor', '柱条 / 进度 / 选中项', '#409eff'),
  color('trackColor', '进度底色', '#ebeef5')
]
const cardProperties = (prefix = 'card', title = '严重', count = 230) => [
  color(`${prefix}Background`, `${title}卡背景`, '#21a64a'),
  color(`${prefix}Text`, `${title}卡文字`, '#ffffff'),
  text(`${prefix}Title`, '级别名称', title),
  number(`${prefix}Count`, `${title}数量`, count),
  number(`${prefix}Pending`, '未派发', 0),
  number(`${prefix}Open`, '未处理', 0),
  number(`${prefix}Done`, '已处理', 0)
]
const tableProperties = [
  color('tableBackground', '告警表背景', '#fff900'),
  text('tableTitle', '告警表标题', '今日告警信息'),
  text('emptyText', '表格空态文字', '暂无数据'),
  number('alarmCount', '告警数量', 0)
]
const rankingProperties = [
  color('rankingBackground', '排名背景', '#f2b9c5'),
  text('rankingTitle', '排名标题', '告警设备排名'),
  text('device1', '设备一名称', '设备一'),
  text('device2', '设备二名称', '设备二'),
  number('percent1', '设备一占比（%）', 70),
  number('percent2', '设备二占比（%）', 70)
]
const periodProperty = {
  ...property('period', '显示周期', 'select', 'week'),
  options: [{ label: '本周', value: 'week' }, { label: '本月', value: 'month' }, { label: '本年', value: 'year' }]
}
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const chartProperties = [
  color('chartBackground', '趋势图背景', '#fff900'),
  text('chartTitle', '趋势图标题', '告警趋势'),
  ...[120, 200, 150, 80, 70, 110, 130].map((value, i) => number(`day${i}`, `${days[i]} 数值`, value))
]
const label = (x, y, content, fill = 'textColor', size = 12) =>
  `<text x="${x}" y="${y}" font-size="${size}" :fill="${fill}">${content}</text>`
const rect = (x, y, width, height, fill, radius = 0) =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" :fill="${fill}"/>`
const line = (x1, y1, x2, y2) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" :stroke="borderColor" stroke-width="1"/>`

function card(x, y, prefix = 'card') {
  return rect(x, y, 200, 88, `${prefix}Background`, 8) +
    label(x + 53, y + 43, `{{${prefix}Count}}`, `${prefix}Text`, 28) +
    label(x + 53, y + 68, `{{${prefix}Title}}`, `${prefix}Text`, 14) +
    ['Pending', 'Open', 'Done'].map((key, i) =>
      label(x + 148, y + 23 + i * 25, `${['未派发', '未处理', '已处理'][i]}  {{${prefix}${key}}}`, `${prefix}Text`)
    ).join('')
}
function tabs(x, y) {
  return ['week', 'month', 'year'].map((key, i) =>
    `<rect x="${x + i * 48}" y="${y}" width="48" height="24" rx="3" :fill="period === '${key}' ? accentColor : trackColor"/>` +
    label(x + i * 48 + 24, y + 17, ['本周', '本月', '本年'][i])
  ).join('')
}
function table(x, y) {
  return rect(x, y, 610, 194, 'tableBackground', 6) +
    label(x + 74, y + 26, '{{tableTitle}}', 'textColor', 16) +
    line(x + 14, y + 42, x + 596, y + 42) +
    ['项目名称', '描述', '状态', '时间'].map((title, i) => label(x + 76 + i * 152, y + 67, title)).join('') +
    line(x + 14, y + 80, x + 596, y + 80) +
    label(x + 305, y + 119, '{{emptyText}}') +
    line(x + 14, y + 151, x + 596, y + 151) +
    label(x + 82, y + 178, '告警数量：{{alarmCount}}')
}
function ranking(x, y) {
  return rect(x, y, 380, 288, 'rankingBackground', 6) +
    label(x + 84, y + 28, '{{rankingTitle}}', 'textColor', 16) + tabs(x + 222, y + 10) +
    [1, 2].map((n, i) => {
      const row = y + 83 + i * 87
      const percent = `Min(100, Max(0, percent${n}))`
      return rect(x + 18, row - 16, 25, 25, 'accentColor', 4) +
        label(x + 30, row + 2, String(n)) + label(x + 105, row + 2, `{{device${n}}}`) +
        rect(x + 54, row + 20, 250, 9, 'trackColor', 4) +
        `<rect x="${x + 54}" y="${row + 20}" :width="${percent} * 2.5" height="9" rx="4" :fill="accentColor"/>` +
        label(x + 339, row + 29, `{{${percent}}}%`)
    }).join('')
}
function chart(x, y) {
  // 模板表达式的 Max 只接受两个参数。
  const max = days.reduce((value, _, i) => `Max(${value}, day${i})`, '1')
  return rect(x, y, 1000, 182, 'chartBackground', 6) +
    label(x + 62, y + 26, '{{chartTitle}}', 'textColor', 16) + tabs(x + 840, y + 8) +
    [0, 1, 2].map(i => line(x + 54, y + 48 + i * 49, x + 975, y + 48 + i * 49)).join('') +
    days.map((day, i) => {
      const left = x + 87 + i * 128
      const height = `Max(0, day${i}) / ${max} * 90`
      return `<rect x="${left}" :y="${y + 146} - (${height})" width="54" :height="${height}" :fill="accentColor"/>` +
        label(left + 27, y + 170, day)
    }).join('')
}
function symbol(id, name, width, height, source, properties) {
  const defaults = Object.fromEntries(properties.map(item => [item.key, item.default]))
  return {
    id, name, category: '告警看板', width, height, ports: [], properties,
    parts: renderSymbolTemplate(source, defaults),
    template: {
      source,
      parameters: properties.map(item => ({ name: item.key, type: typeof item.default, value: item.default }))
    }
  }
}
const cards = [...cardProperties('severe'), ...cardProperties('urgent', '紧急', 129), ...cardProperties('normal', '一般', 492)]
export const ALARM_DASHBOARD_PLUGIN = {
  id: 'alarm-dashboard',
  symbols: [
    symbol('alarm-stat-card', '告警统计卡', 200, 88, card(0, 0), cardProperties()),
    symbol('alarm-information-table', '今日告警信息', 610, 194, table(0, 0), [...shared, ...tableProperties]),
    symbol('alarm-device-ranking', '告警设备排名', 380, 288, ranking(0, 0), [...shared, ...rankingProperties, periodProperty]),
    symbol('alarm-trend-chart', '告警趋势柱图', 1000, 182, chart(0, 0), [...shared, ...chartProperties, periodProperty]),
    symbol('alarm-dashboard', '告警看板（组合）', 1000, 480,
      card(0, 0, 'severe') + card(205, 0, 'urgent') + card(410, 0, 'normal') + table(0, 94) + ranking(620, 0) + chart(0, 298),
      [...shared, ...cards, ...tableProperties, ...rankingProperties, ...chartProperties, periodProperty])
  ]
}
