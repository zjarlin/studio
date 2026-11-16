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

// 组合控件图元族：用轻量卡片承载设备信息、表格、时间轴与表单等常见工业页面块。
// 所有外观都由模板参数生成，节点配置覆盖默认值；不读取宿主数据，也不执行脚本。

/** 卡片底板：标题区、顶部强调线和外边框在所有卡片里保持同一套层级。 */
const card = (width, height, body = 'background') =>
  rect(1, 1, width - 2, height - 2, body, 10) +
  rect(1, 1, width - 2, 44, '#f8fafc', 9) +
  rect(10, 1, width - 20, 3, 'accentColor', 2) +
  line(1, 45, width - 1, 45) +
  rect(1, 1, width - 2, height - 2, 'none', 10, 'borderColor', 1)

/** 卡片标题：主标题 + 可选副标题 + 右侧状态点与状态文字。 */
const header = (width, title, subtitle = '', stateText = '', stateColor = 'accentColor') =>
  label(width / 2, 22, `{{${title}}}`, 'textColor', 15) +
  (subtitle ? label(width / 2, 37, `{{${subtitle}}}`, 'mutedColor', 11) : '') +
  (stateText ? dot(width - 44, 19, stateColor) + label(width - 26, 23, `{{${stateText}}}`, stateColor, 10) : '')

/** 设备角标：浅蓝底板 + 加号圆环，所有设备类卡片的统一图标。 */
const deviceIcon = (x, y, colorName = 'accentColor') =>
  rect(x - 17, y - 17, 34, 34, '#eef5ff', 8) +
  `<circle cx="${x}" cy="${y}" r="9" ${paint('fill', 'none')} ${paint('stroke', colorName)} stroke-width="2"/>` +
  path(`M ${x - 4} ${y} H ${x + 4} M ${x} ${y - 4} V ${y + 4}`, 'none', colorName, 2)

/** 条件勾叉：布尔为真画绿底对勾，否则画灰底叉。 */
const statusPath = (x, y, ok) =>
  `<circle cx="${x}" cy="${y}" r="8" ${paint('fill', `${ok} ? '#eaf7f0' : '#f2f3f5'`)} ${paint('stroke', `${ok} ? '#18a058' : '#c8c9cc'`)} stroke-width="1"/>` +
  `<path v-if="${ok}" d="M ${x - 4} ${y} l 3 3 l 5 -6" ${paint('fill', 'none')} ${paint('stroke', '#18a058')} stroke-width="2"/>` +
  `<path v-if="!(${ok})" d="M ${x - 3} ${y - 3} l 6 6 M ${x + 3} ${y - 3} l -6 6" ${paint('fill', 'none')} ${paint('stroke', '#909399')} stroke-width="2"/>`

/**
 * 设备面板：顶部设备标题 + 四行实时参数 + 启动/停止按钮。
 * 表头、单位与行距固定，值通过属性覆盖；按钮只画外观，动作由画布事件绑定负责。
 */
function devicePanel() {
  const width = 300
  const height = 200
  const rows = [68, 96, 124, 152]
  return card(width, height) +
    deviceIcon(28, 25) +
    header(width, 'title', 'subtitle', 'stateText', 'stateColor') +
    rows.map((y, index) => {
      const n = index + 1
      const unit = ['MPa', 'm³/h', '℃', 'A'][index]
      return rect(16, y - 13, 4, 18, 'accentColor', 2) +
        label(46, y, `{{label${n}}}`, 'mutedColor', 10) +
        label(100, y, `{{value${n}}}`, 'textColor', 13) +
        label(246, y, unit, 'mutedColor', 10) +
        (index < rows.length - 1 ? line(16, y + 11, width - 16, y + 11) : '')
    }).join('') +
    rect(176, 168, 52, 22, 'accentColor', 5) +
    label(202, 183, `{{startText}}`, '#ffffff', 10) +
    rect(236, 168, 52, 22, 'none', 5, 'borderColor', 1) +
    label(262, 183, `{{stopText}}`, 'textColor', 10)
}

/** 设备卡片：2×2 指标栅格，适合泵、风机、压缩机等单设备摘要。 */
function deviceCard() {
  const width = 300
  const height = 190
  const cells = [
    [82, 70], [228, 70], [82, 120], [228, 120]
  ]
  return card(width, height) +
    rect(16, 15, 30, 20, '#eef5ff', 6) +
    label(31, 29, 'EQ', 'accentColor', 10) +
    header(width, 'title', 'subtitle', 'stateText', 'stateColor') +
    cells.map(([x, y], index) => {
      const n = index + 1
      return label(x, y, `{{label${n}}}`, 'mutedColor', 10) +
        label(x, y + 21, `{{value${n}}}`, 'textColor', 16) +
        (index < 2 ? '' : line(x - 56, y - 22, x + 56, y - 22, '#f0f1f5'))
    }).join('')
}

/** 开关卡片：左侧状态说明 + 右侧胶囊开关，开关位置由布尔参数驱动。 */
function switchCard() {
  const width = 300
  const height = 190
  return card(width, height) +
    header(width, 'title') +
    rect(20, 72, 48, 48, '#eef5ff', 12) +
    `<circle cx="44" cy="96" r="11" ${paint('fill', 'accentColor')}/>` +
    path('M 37 99 Q 44 82 51 99 Q 44 108 37 99', 'none', '#ffffff', 2) +
    label(101, 92, `{{switchOn ? onText : offText}}`, 'textColor', 14) +
    label(135, 116, `{{hint}}`, 'mutedColor', 11) +
    rect(218, 79, 64, 32, "switchOn ? accentColor : '#dcdfe6'", 16) +
    `<circle :cx="switchOn ? 264 : 236" cy="95" r="12" ${paint('fill', '#ffffff')}/>`
}

/** 启动条件：四条可勾选条件 + 底部统计，汇总数字由四个布尔值实时计算。 */
function startConditions() {
  const width = 300
  const height = 200
  const rows = [64, 94, 124, 154]
  const total = '(c1 ? 1 : 0) + (c2 ? 1 : 0) + (c3 ? 1 : 0) + (c4 ? 1 : 0)'
  return card(width, height) +
    header(width, 'title') +
    rows.map((y, index) => {
      const n = index + 1
      return statusPath(24, y, `c${n}`) +
        label(100, y + 4, `{{condition${n}}}`, 'textColor', 11)
    }).join('') +
    rect(16, 174, width - 32, 18, "(c1 && c2 && c3 && c4) ? '#eaf7f0' : '#fff7e6'", 5) +
    label(width / 2, 187, `{{${total}}}/4 条件满足 · {{(c1 && c2 && c3 && c4) ? '可以启动' : '暂不可启动'}}`, "(c1 && c2 && c3 && c4) ? '#18a058' : '#b88230'", 10)
}

/** 参数表单：四行标签/输入框 + 保存、重置按钮；按钮事件由画布事件绑定负责。 */
function parameterForm() {
  const width = 300
  const height = 220
  const rows = [64, 98, 132, 166]
  return card(width, height) +
    header(width, 'title') +
    rows.map((y, index) => {
      const n = index + 1
      return label(52, y + 4, `{{label${n}}}`, 'mutedColor', 10) +
        rect(128, y - 14, 154, 22, '#fbfcfe', 4, 'borderColor', 1) +
        label(200, y + 2, `{{value${n}}}`, 'textColor', 11) +
        path(`M 262 ${y - 6} l 5 5 l 5 -5`, 'none', 'mutedColor', 1.5)
    }).join('') +
    rect(160, 186, 56, 22, 'accentColor', 5) +
    label(188, 201, `{{saveText}}`, '#ffffff', 10) +
    rect(224, 186, 56, 22, 'none', 5, 'borderColor', 1) +
    label(252, 201, `{{resetText}}`, 'textColor', 10)
}

/** 数据表格：标题、四列表头与四行数据，状态列带独立颜色和状态点。 */
function dataTable() {
  const width = 400
  const height = 200
  const rows = [80, 107, 134, 161]
  return card(width, height) +
    header(width, 'title') +
    rect(12, 52, width - 24, 22, '#f5f7fa', 4) +
    label(55, 67, `{{timeLabel}}`, 'mutedColor', 10) +
    label(150, 67, `{{pointLabel}}`, 'mutedColor', 10) +
    label(250, 67, `{{valueLabel}}`, 'mutedColor', 10) +
    label(340, 67, `{{statusLabel}}`, 'mutedColor', 10) +
    rows.map((y, index) => {
      const n = index + 1
      return rect(12, y - 12, width - 24, 26, index % 2 === 0 ? '#ffffff' : '#fafbfc', 3) +
        label(55, y + 4, `{{time${n}}}`, 'textColor', 10) +
        label(150, y + 4, `{{point${n}}}`, 'textColor', 10) +
        label(250, y + 4, `{{value${n}}}`, 'textColor', 11) +
        dot(303, y, `statusColor${n}`, 3) +
        label(342, y + 4, `{{status${n}}}`, `statusColor${n}`, 10) +
        line(12, y + 19, width - 12, y + 19, '#f0f1f5')
    }).join('')
}

/** 信息卡片：四行键值对 + 编辑/详情按钮，最后一行前带状态点。 */
function infoCard() {
  const width = 300
  const height = 190
  const rows = [65, 90, 115, 140]
  return card(width, height) +
    header(width, 'title') +
    rows.map((y, index) => {
      const n = index + 1
      return label(56, y, `{{label${n}}}`, 'mutedColor', 10) +
        (index === 3 ? dot(173, y - 4, 'stateColor', 3) : '') +
        label(226, y, `{{value${n}}}`, 'textColor', 11) +
        line(16, y + 9, width - 16, y + 9, '#f0f1f5')
    }).join('') +
    rect(154, 159, 56, 22, 'none', 5, 'borderColor', 1) +
    label(182, 174, `{{editText}}`, 'textColor', 10) +
    rect(220, 159, 56, 22, 'accentColor', 5) +
    label(248, 174, `{{detailText}}`, '#ffffff', 10)
}

/** 分组框：分段虚线边框 + 中央拖放提示，作为组合控件的容器占位。 */
function groupBox() {
  const width = 300
  const height = 190
  const horizontal = Array.from({ length: 16 }, (_, index) =>
    rect(2 + index * 18, 1, 11, 2, 'borderColor', 1) + rect(2 + index * 18, height - 3, 11, 2, 'borderColor', 1)
  ).join('')
  const vertical = Array.from({ length: 10 }, (_, index) =>
    rect(1, 10 + index * 18, 2, 11, 'borderColor', 1) + rect(width - 3, 10 + index * 18, 2, 11, 'borderColor', 1)
  ).join('')
  return horizontal + vertical +
    rect(78, 10, 144, 25, '#f8fafc', 8, 'borderColor', 1) +
    label(width / 2, 27, `{{title}}`, 'textColor', 12) +
    rect(14, 48, width - 28, height - 64, '#fbfcfe', 6) +
    label(width / 2, 106, `{{hint}}`, 'mutedColor', 11) +
    path('M 136 119 H 164 M 150 111 V 127', 'none', 'mutedColor', 1.5)
}

/** 设备列表：三行设备摘要，每行包含名称、副标题、状态点和状态文字。 */
function deviceList() {
  const width = 300
  const height = 210
  const rows = [58, 105, 152]
  return card(width, height) +
    header(width, 'title') +
    rows.map((y, index) => {
      const n = index + 1
      return rect(14, y - 14, width - 28, 38, '#fbfcfe', 5) +
        rect(24, y - 8, 24, 24, '#eef5ff', 6) +
        path(`M 30 ${y + 4} H 42 M 36 ${y - 2} V ${y + 10}`, 'none', 'accentColor', 1.5) +
        label(104, y - 1, `{{name${n}}}`, 'textColor', 11) +
        label(104, y + 13, `{{subtitle${n}}}`, 'mutedColor', 9) +
        dot(250, y, `stateColor${n}`, 3) +
        label(272, y + 4, `{{state${n}}}`, `stateColor${n}`, 10)
    }).join('')
}

/** 事件时间轴：竖向轨道 + 五条事件，时间和事件文字都可用属性覆盖。 */
function eventTimeline() {
  const width = 300
  const height = 220
  const rows = [62, 90, 118, 146, 174]
  return card(width, height) +
    header(width, 'title') +
    line(24, 52, 24, rows[rows.length - 1] + 8, '#e4e7ed') +
    rows.map((y, index) => {
      const n = index + 1
      return `<circle cx="24" cy="${y}" r="5" ${paint('fill', `eventColor${n}`)} ${paint('stroke', '#ffffff')} stroke-width="2"/>` +
        label(52, y + 4, `{{time${n}}}`, 'mutedColor', 9) +
        label(180, y + 4, `{{event${n}}}`, `eventColor${n}`, 10)
    }).join('')
}

/** 设备档案：两列三行键值网格，字段名与值分别配置。 */
function deviceProfile() {
  const width = 320
  const height = 190
  const cells = [
    [80, 66], [240, 66], [80, 106], [240, 106], [80, 146], [240, 146]
  ]
  return card(width, height) +
    header(width, 'title') +
    line(160, 55, 160, 174, '#f0f1f5') +
    cells.map(([x, y], index) => {
      const n = index + 1
      return label(x, y, `{{label${n}}}`, 'mutedColor', 9) +
        label(x, y + 17, `{{value${n}}}`, 'textColor', 11)
    }).join('')
}

/** 折叠面板：展开时显示三行参数与两个分组入口；收起时只保留标题和分组入口。 */
function collapsePanel() {
  const width = 300
  const height = 210
  const rows = [66, 92, 118]
  const detail = rows.map((y, index) => {
    const n = index + 1
    return label(56, y + 4, `{{label${n}}}`, 'mutedColor', 10) +
      label(244, y + 4, `{{value${n}}}`, 'textColor', 11) +
      line(16, y + 12, width - 16, y + 12, '#f0f1f5')
  }).join('')
  return card(width, height) +
    header(width, 'title') +
    path('M 278 20 l 6 6 l 6 -6', 'none', 'mutedColor', 1.5) +
    (detail ? `<g v-if="expanded">${detail}</g>` : '') +
    label(56, 154, `{{section1}}`, 'textColor', 10) +
    path('M 272 149 l 6 6 l -6 6', 'none', 'mutedColor', 1.5) +
    label(56, 184, `{{section2}}`, 'textColor', 10) +
    path('M 272 179 l 6 6 l -6 6', 'none', 'mutedColor', 1.5)
}

/** 区块标题：左侧强调条 + 标题 + 更新时间 + 右侧操作文字。 */
function sectionHeader() {
  const width = 320
  const height = 52
  return rect(1, 1, width - 2, height - 2, 'background', 8) +
    rect(1, 1, width - 2, height - 2, 'none', 8, 'borderColor', 1) +
    rect(12, 14, 4, 24, 'accentColor', 2) +
    label(78, 33, `{{title}}`, 'textColor', 14) +
    label(214, 33, `{{meta}}`, 'mutedColor', 9) +
    label(294, 33, `{{action}}`, 'accentColor', 10)
}

/** 用户卡片：头像首字 + 姓名 + 角色 + 在线状态。 */
function userCard() {
  const width = 300
  const height = 110
  return rect(1, 1, width - 2, height - 2, 'background', 10) +
    rect(1, 1, width - 2, height - 2, 'none', 10, 'borderColor', 1) +
    `<circle cx="46" cy="55" r="24" ${paint('fill', '#eef5ff')} ${paint('stroke', 'accentColor')} stroke-width="1"/>` +
    label(46, 61, `{{avatar}}`, 'accentColor', 18) +
    label(126, 48, `{{name}}`, 'textColor', 14) +
    label(126, 72, `{{role}}`, 'mutedColor', 10) +
    dot(250, 44, '#18a058', 3) +
    label(274, 48, `{{statusText}}`, '#18a058', 9)
}

/** 组合控件统一走共享工厂，仅固定分类名。 */
const symbol = (id, name, width, height, source, properties) =>
  createSymbol({ category: '组合控件', id, name, width, height, source, properties })

const devicePanelProperties = [
  ...common,
  text('title', '设备名称', '示例泵组'),
  text('subtitle', '设备型号', 'PU-101 · 离心泵'),
  text('stateText', '状态文字', '运行'),
  color('stateColor', '状态颜色', '#18a058'),
  text('label1', '指标一名称', '压力'),
  text('value1', '指标一数值', '0.72'),
  text('label2', '指标二名称', '流量'),
  text('value2', '指标二数值', '42.6'),
  text('label3', '指标三名称', '温度'),
  text('value3', '指标三数值', '45.2'),
  text('label4', '指标四名称', '电流'),
  text('value4', '指标四数值', '28.4'),
  text('startText', '启动按钮', '启动'),
  text('stopText', '停止按钮', '停止')
]

const deviceCardProperties = [
  ...common,
  text('title', '设备名称', '示例设备'),
  text('subtitle', '设备编号', 'AC-101'),
  text('stateText', '状态文字', '运行'),
  color('stateColor', '状态颜色', '#18a058'),
  text('label1', '指标一名称', '排气压力'),
  text('value1', '指标一数值', '0.72 MPa'),
  text('label2', '指标二名称', '排气温度'),
  text('value2', '指标二数值', '86 ℃'),
  text('label3', '指标三名称', '电压'),
  text('value3', '指标三数值', '386 V'),
  text('label4', '指标四名称', '累计运行'),
  text('value4', '指标四数值', '1286 h')
]

const switchCardProperties = [
  ...common,
  text('title', '标题', '循环水泵'),
  boolean('switchOn', '开关状态', false),
  text('onText', '开启文字', '运行中'),
  text('offText', '关闭文字', '已停止'),
  text('hint', '辅助说明', '点击开关切换运行状态')
]

const startConditionProperties = [
  ...common,
  text('title', '标题', '示例设备 · 启动条件'),
  text('condition1', '条件一', '润滑液位正常'),
  boolean('c1', '条件一满足', true),
  text('condition2', '条件二', '冷却水流量正常'),
  boolean('c2', '条件二满足', true),
  text('condition3', '条件三', '急停已复位'),
  boolean('c3', '条件三满足', false),
  text('condition4', '条件四', '出口阀已打开'),
  boolean('c4', '条件四满足', true)
]

const parameterFormProperties = [
  ...common,
  text('title', '标题', '参数设置'),
  text('label1', '字段一', '温度设定'),
  text('value1', '值一', '85 ℃'),
  text('label2', '字段二', '压力上限'),
  text('value2', '值二', '1.20 MPa'),
  text('label3', '字段三', '运行模式'),
  text('value3', '值三', '自动'),
  text('label4', '字段四', '备注'),
  text('value4', '值四', '夜间运行'),
  text('saveText', '保存按钮', '保存'),
  text('resetText', '重置按钮', '重置')
]

const dataTableProperties = [
  ...common,
  text('title', '标题', '数据表格'),
  text('timeLabel', '时间列名', '时间'),
  text('pointLabel', '点位列名', '点位'),
  text('valueLabel', '数值列名', '数值'),
  text('statusLabel', '状态列名', '状态'),
  text('time1', '第一行时间', '10:02'),
  text('point1', '第一行点位', 'AI-101'),
  text('value1', '第一行数值', '0.62'),
  text('status1', '第一行状态', '正常'),
  color('statusColor1', '第一行状态色', '#18a058'),
  text('time2', '第二行时间', '10:05'),
  text('point2', '第二行点位', 'AI-203'),
  text('value2', '第二行数值', '321.4'),
  text('status2', '第二行状态', '报警'),
  color('statusColor2', '第二行状态色', '#e74c3c'),
  text('time3', '第三行时间', '10:11'),
  text('point3', '第三行点位', 'AI-305'),
  text('value3', '第三行数值', '86.2'),
  text('status3', '第三行状态', '正常'),
  color('statusColor3', '第三行状态色', '#18a058'),
  text('time4', '第四行时间', '10:18'),
  text('point4', '第四行点位', 'AI-402'),
  text('value4', '第四行数值', '45.0'),
  text('status4', '第四行状态', '预警'),
  color('statusColor4', '第四行状态色', '#e6a23c')
]

const infoCardProperties = [
  ...common,
  text('title', '标题', '设备信息'),
  text('label1', '字段一', '设备编号'),
  text('value1', '值一', 'EQ-101'),
  text('label2', '字段二', '型号'),
  text('value2', '值二', 'ISG100-160'),
  text('label3', '字段三', '额定功率'),
  text('value3', '值三', '15 kW'),
  text('label4', '字段四', '运行状态'),
  text('value4', '值四', '运行'),
  color('stateColor', '状态颜色', '#18a058'),
  text('editText', '编辑按钮', '编辑'),
  text('detailText', '详情按钮', '详情')
]

const groupBoxProperties = [
  ...common,
  text('title', '标题', '进料控制'),
  text('hint', '占位提示', '拖入控件')
]

const deviceListProperties = [
  ...common,
  text('title', '标题', '设备列表'),
  text('name1', '第一行名称', '1# 示例设备'),
  text('subtitle1', '第一行摘要', '运行 · 32 分钟'),
  text('state1', '第一行状态', '运行'),
  color('stateColor1', '第一行状态色', '#18a058'),
  text('name2', '第二行名称', '2# 示例设备'),
  text('subtitle2', '第二行摘要', '待启动 · 10:05'),
  text('state2', '第二行状态', '停止'),
  color('stateColor2', '第二行状态色', '#909399'),
  text('name3', '第三行名称', '3# 示例设备'),
  text('subtitle3', '第三行摘要', '过载保护 · 10:11'),
  text('state3', '第三行状态', '故障'),
  color('stateColor3', '第三行状态色', '#e74c3c')
]

const timelineProperties = [
  ...common,
  text('title', '标题', '事件时间轴'),
  text('time1', '事件一时间', '08:25'),
  text('event1', '事件一内容', '启动 1# 示例设备'),
  color('eventColor1', '事件一颜色', '#2f7cf6'),
  text('time2', '事件二时间', '08:26'),
  text('event2', '事件二内容', '冷却水压力偏低（预警）'),
  color('eventColor2', '事件二颜色', '#e6a23c'),
  text('time3', '事件三时间', '08:27'),
  text('event3', '事件三内容', '密封温度偏高（报警）'),
  color('eventColor3', '事件三颜色', '#e74c3c'),
  text('time4', '事件四时间', '08:28'),
  text('event4', '事件四内容', '已复位，恢复运行'),
  color('eventColor4', '事件四颜色', '#18a058'),
  text('time5', '事件五时间', '08:29'),
  text('event5', '事件五内容', '系统稳定'),
  color('eventColor5', '事件五颜色', '#909399')
]

const deviceProfileProperties = [
  ...common,
  text('title', '标题', '设备档案'),
  text('label1', '字段一', '设备编号'),
  text('value1', '值一', 'EQ-101'),
  text('label2', '字段二', '型号'),
  text('value2', '值二', 'ISG100-160'),
  text('label3', '字段三', '额定功率'),
  text('value3', '值三', '15 kW'),
  text('label4', '字段四', '额定流量'),
  text('value4', '值四', '100 m³/h'),
  text('label5', '字段五', '生产厂家'),
  text('value5', '值五', '示例厂家'),
  text('label6', '字段六', '安装日期'),
  text('value6', '值六', '2024-06-12')
]

const collapseProperties = [
  ...common,
  text('title', '标题', '基本参数'),
  boolean('expanded', '默认展开', true),
  text('label1', '字段一', '启动延时'),
  text('value1', '值一', '5 s'),
  text('label2', '字段二', '停机延时'),
  text('value2', '值二', '10 s'),
  text('label3', '字段三', '运行模式'),
  text('value3', '值三', '自动'),
  text('section1', '分组一', '高级参数'),
  text('section2', '分组二', '报警设置')
]

const sectionHeaderProperties = [
  ...common,
  text('title', '标题', '运行参数'),
  text('meta', '辅助信息', '更新于 12:00:08'),
  text('action', '右侧操作', '更多')
]

const userCardProperties = [
  ...common,
  text('avatar', '头像文字', '王'),
  text('name', '姓名', '示例用户'),
  text('role', '角色', '当班操作员'),
  text('statusText', '状态文字', '在线')
]

/** 告警列表：带级别色块的紧凑表格，行高固定，便于与数据表格混排。 */
function alarmList() {
  const width = 400
  const height = 220
  const rows = [84, 112, 140, 168]
  const head = [['levelLabel', 34], ['timeLabel', 78], ['pointLabel', 172], ['messageLabel', 330]]
  return card(width, height) +
    header(width, 'title') +
    rect(12, 52, width - 24, 22, '#f5f7fa', 4) +
    head.map(([name, x]) => label(x, 67, `{{${name}}}`, 'mutedColor', 10)).join('') +
    rows.map((y, index) => {
      const n = index + 1
      return rect(12, y - 12, width - 24, 26, index % 2 === 0 ? '#ffffff' : '#fafbfc', 3) +
        rect(16, y - 8, 5, 18, `levelColor${n}`, 2) +
        label(38, y + 4, `{{level${n}}}`, `levelColor${n}`, 10) +
        label(86, y + 4, `{{time${n}}}`, 'textColor', 10) +
        label(164, y + 4, `{{point${n}}}`, 'textColor', 10) +
        label(262, y + 4, `{{message${n}}}`, 'textColor', 10) +
        line(12, y + 19, width - 12, y + 19, '#f0f1f5')
    }).join('')
}

/** 趋势卡片：用折线路径表达趋势形状，坐标轴与刻度只画结构，不接入真实采样序列。 */
function trendCard() {
  const width = 400
  const height = 220
  const top = 66
  const bottom = 172
  const axis = [62, 130, 200, 268, 336]
  return card(width, height) +
    header(width, 'title', '', 'seriesText', 'seriesColor') +
    axis.map((x, index) => {
      const n = index + 1
      return line(x, top, x, bottom, '#f0f1f5') +
        label(x, 188, `{{tick${n}}}`, 'mutedColor', 9) +
        line(40, index === 0 ? top : top + (bottom - top) * index / 3, width - 16, index === 0 ? top : top + (bottom - top) * index / 3, '#f0f1f5')
    }).join('') +
    path('M 62 150 L 130 128 L 200 138 L 268 100 L 336 112', 'none', 'seriesColor', 2) +
    `<circle cx="268" cy="100" r="4" ${paint('fill', 'seriesColor')}/>` +
    label(336, 202, `{{valueText}}`, 'textColor', 11) +
    label(48, 202, `{{unit}}`, 'mutedColor', 10)
}

/** 仪表盘卡：半圆刻度盘 + 指针 + 中心读数，量程与状态色可配置。 */
function gaugeCard() {
  const width = 300
  const height = 220
  const cx = 150
  const cy = 128
  const r = 62
  return card(width, height) +
    header(width, 'title') +
    `<path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" ${paint('fill', 'none')} ${paint('stroke', '#dcdfe6')} stroke-width="10"/>` +
    `<path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx} ${cy - r}" ${paint('fill', 'none')} ${paint('stroke', 'stateColor')} stroke-width="10"/>` +
    `<line v-if="Int(Max(0, Min(100, percent)) / 10) === 0" x1="150" y1="128" x2="100.0" y2="128.0" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<line v-if="Int(Max(0, Min(100, percent)) / 10) === 1" x1="150" y1="128" x2="102.4" y2="112.5" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<line v-if="Int(Max(0, Min(100, percent)) / 10) === 2" x1="150" y1="128" x2="109.5" y2="98.6" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<line v-if="Int(Max(0, Min(100, percent)) / 10) === 3" x1="150" y1="128" x2="120.6" y2="87.5" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<line v-if="Int(Max(0, Min(100, percent)) / 10) === 4" x1="150" y1="128" x2="134.5" y2="80.4" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<line v-if="Int(Max(0, Min(100, percent)) / 10) === 5" x1="150" y1="128" x2="150.0" y2="78.0" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<line v-if="Int(Max(0, Min(100, percent)) / 10) === 6" x1="150" y1="128" x2="165.5" y2="80.4" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<line v-if="Int(Max(0, Min(100, percent)) / 10) === 7" x1="150" y1="128" x2="179.4" y2="87.5" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<line v-if="Int(Max(0, Min(100, percent)) / 10) === 8" x1="150" y1="128" x2="190.5" y2="98.6" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<line v-if="Int(Max(0, Min(100, percent)) / 10) === 9" x1="150" y1="128" x2="197.6" y2="112.5" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<line v-if="Int(Max(0, Min(100, percent)) / 10) === 10" x1="150" y1="128" x2="200.0" y2="128.0" ${paint('stroke', 'textColor')} stroke-width="3"/>` +
    `<circle cx="${cx}" cy="${cy}" r="6" ${paint('fill', 'textColor')}/>` +
    label(cx - 46, 76, `{{minText}}`, 'mutedColor', 9) +
    label(cx + 44, 76, `{{maxText}}`, 'mutedColor', 9) +
    label(cx, 158, `{{valueText}}`, 'stateColor', 18) +
    label(cx, 174, `{{unit}}`, 'mutedColor', 10) +
    dot(width - 56, 25, 'stateColor', 4) +
    label(width - 36, 29, `{{stateText}}`, 'stateColor', 10)
}

/** 状态灯板：2×3 设备灯栅格，每格为设备名 + 状态灯，适合看门狗巡检屏。 */
function statusBoard() {
  const width = 320
  const height = 200
  const cells = [
    [80, 74], [240, 74], [80, 122], [240, 122], [80, 170], [240, 170]
  ]
  return card(width, height) +
    header(width, 'title') +
    cells.map(([x, y], index) => {
      const n = index + 1
      return rect(x - 68, y - 16, 136, 34, '#fbfcfe', 6, 'borderColor', 1) +
        dot(x - 48, y - 4, `stateColor${n}`, 6) +
        label(x - 24, y, `{{name${n}}}`, 'textColor', 10) +
        label(x + 44, y, `{{state${n}}}`, `stateColor${n}`, 10)
    }).join('')
}

/** 工艺流程条：设备节点按介质方向连线，用箭头强调流向，节点状态用描边色表达。 */
function processStrip() {
  const width = 400
  const height = 140
  const xs = [56, 200, 344]
  const cy = 82
  const connectors = xs.slice(0, -1).map((x, index) => {
    const n = index + 1
    const x2 = xs[index + 1]
    return path(`M ${x + 26} ${cy} H ${x2 - 32}`, 'none', 'mutedColor', 2) +
      path(`M ${x2 - 38} ${cy - 5} l 7 5 l -7 5`, 'none', 'mutedColor', 2) +
      label((x + x2) / 2, cy - 12, `{{flow${n}}}`, 'mutedColor', 9)
  }).join('')
  return card(width, height) +
    header(width, 'title') +
    connectors +
    xs.map((x, index) => {
      const n = index + 1
      return rect(x - 26, cy - 26, 52, 52, `nodeFill${n}`, 10, `nodeColor${n}`, 2) +
        `<circle cx="${x}" cy="${cy}" r="13" ${paint('fill', 'none')} ${paint('stroke', `nodeColor${n}`)} stroke-width="2"/>` +
        path(`M ${x - 6} ${cy} H ${x + 6} M ${x} ${cy - 6} V ${cy + 6}`, 'none', `nodeColor${n}`, 2) +
        label(x, cy + 44, `{{node${n}}}`, 'textColor', 10)
    }).join('')
}

/** 统计卡：大数字 + 同比 + 单位，用于产能、能耗等汇总指标。 */
function statCard() {
  const width = 300
  const height = 140
  return card(width, height) +
    header(width, 'title', '', 'trendText', 'trendColor') +
    rect(20, 62, 34, 34, '#eef5ff', 8) +
    rect(27, 78, 5, 10, 'accentColor', 1) +
    rect(34, 72, 5, 16, 'accentColor', 1) +
    rect(41, 76, 5, 12, "accentColor + '55'", 1) +
    label(196, 94, `{{valueText}}`, 'textColor', 26) +
    label(268, 94, `{{unit}}`, 'mutedColor', 11) +
    label(196, 120, `{{hint}}`, 'mutedColor', 10) +
    line(16, 132, width - 16, 132, '#f0f1f5')
}

/** 分页条：上一页 / 页码 / 下一页 / 每页条数，翻页动作由画布事件绑定负责。 */
function paginationBar() {
  const width = 400
  const height = 52
  return rect(1, 1, width - 2, height - 2, 'background', 8) +
    rect(1, 1, width - 2, height - 2, 'none', 8, 'borderColor', 1) +
    rect(16, 16, 44, 20, '#fbfcfe', 5, 'borderColor', 1) +
    label(38, 30, `{{prevText}}`, 'textColor', 10) +
    rect(72, 16, 30, 20, 'accentColor', 5) +
    label(87, 30, `{{pageText}}`, '#ffffff', 10) +
    rect(112, 16, 44, 20, '#fbfcfe', 5, 'borderColor', 1) +
    label(134, 30, `{{nextText}}`, 'textColor', 10) +
    label(232, 30, `{{totalText}}`, 'mutedColor', 10) +
    rect(284, 16, 68, 20, '#fbfcfe', 5, 'borderColor', 1) +
    label(312, 30, `{{sizeText}}`, 'textColor', 10) +
    path('M 338 23 l 5 5 l 5 -5', 'none', 'mutedColor', 1.5)
}

/** 面包屑：路径层级 + 分隔符，层级数量固定为四段。 */
function breadcrumb() {
  const width = 360
  const height = 40
  const separators = [100, 182, 262]
  const crumbs = [[56, 1, 'mutedColor', 11], [140, 2, 'mutedColor', 11], [220, 3, 'mutedColor', 11], [310, 4, 'textColor', 12]]
  return rect(1, 1, width - 2, height - 2, 'background', 8) +
    rect(1, 1, width - 2, height - 2, 'none', 8, 'borderColor', 1) +
    crumbs.map(([x, n, fill, size]) => label(x, 25, `{{crumb${n}}}`, fill, size)).join('') +
    separators.map(x => path(`M ${x - 3} 15 l 5 5 l -5 5`, 'none', 'mutedColor', 1.5)).join('')
}

/** 步骤条：四步节点 + 连接线，完成/进行中/未开始由三个布尔参数驱动。 */
function stepBar() {
  const width = 400
  const height = 90
  const xs = [52, 152, 252, 352]
  const cy = 44
  const connectors = xs.slice(0, -1).map((x, index) => {
    const n = index + 1
    const x2 = xs[index + 1]
    return path(`M ${x + 16} ${cy} H ${x2 - 16}`, 'none', `step${n} ? accentColor : borderColor`, 2) +
      path(`M ${x2 - 9} ${cy - 4} l 6 4 l -6 4`, `step${n} ? accentColor : borderColor`, 'none', 0)
  }).join('')
  return card(width, height) +
    header(width, 'title') +
    connectors +
    xs.map((x, index) => {
      const n = index + 1
      const prev = n === 1 ? '' : ` && step${n - 1}`
      return `<circle cx="${x}" cy="${cy}" r="14" ${paint('fill', `step${n} ? accentColor : '#f5f7fa'`)} ${paint('stroke', `step${n} ? accentColor : borderColor`)} stroke-width="2"/>` +
        (n === 1
          ? path(`M ${x - 6} ${cy} l 4 4 l 8 -8`, 'none', '#ffffff', 2)
          : label(x, cy + 4, `${n}`, `step${n} ? '#ffffff' : mutedColor`, 11)) +
        label(x, cy + 34, `{{step${n}Text}}`, `step${n} ? textColor : mutedColor`, 10)
    }).join('')
}

/** 进度卡：单行进度条 + 百分比 + 说明，进度范围 0–100。 */
function progressCard() {
  const width = 300
  const height = 160
  const y = 96
  return card(width, height) +
    header(width, 'title', '', 'percentText', 'accentColor') +
    rect(20, y - 9, width - 72, 18, '#f0f1f5', 9) +
    `<rect :x="20" :y="${y - 9}" :width="228 * Max(0, Min(100, progress)) / 100" :height="18" rx="9" ${paint('fill', 'accentColor')}/>` +
    label(width - 40, y + 5, `{{percentText}}`, 'textColor', 12) +
    label(width / 2, 134, `{{hint}}`, 'mutedColor', 10)
}

/** 报警等级图例：四个等级色块，用于报警类页面的视觉约定说明。 */
function alarmLegend() {
  const width = 300
  const height = 120
  const rows = [58, 84]
  return card(width, height) +
    header(width, 'title') +
    rows.map((y, row) => {
      const items = row === 0 ? ['1', '2'] : ['3', '4']
      return items.map((n, column) => {
        const x = column === 0 ? 88 : 212
        return rect(x - 68, y - 11, 136, 24, '#fbfcfe', 5, 'borderColor', 1) +
          rect(x - 58, y - 7, 6, 16, `levelColor${n}`, 2) +
          label(x - 42, y + 4, `{{level${n}}}`, `levelColor${n}`, 10) +
          label(x + 26, y + 4, `{{desc${n}}}`, 'textColor', 10)
      }).join('')
    }).join('')
}

/** 参数滑块：轨道 + 当前值手柄 + 数值说明，拖动动作由画布事件绑定负责。 */
function sliderField() {
  const width = 300
  const height = 110
  const y = 66
  return card(width, height) +
    header(width, 'title', '', 'valueText', 'accentColor') +
    line(24, y, width - 40, y, '#dcdfe6', 6) +
    `<line :x1="24" :y1="${y}" :x2="24 + 236 * Max(0, Min(100, progress)) / 100" :y2="${y}" ${paint('stroke', 'accentColor')} stroke-width="6"/>` +
    `<circle :cx="24 + 236 * Max(0, Min(100, progress)) / 100" cy="${y}" r="11" fill="#ffffff" ${paint('stroke', 'accentColor')} stroke-width="3"/>` +
    label(40, y + 32, `{{minText}}`, 'mutedColor', 10) +
    label(width - 40, y + 32, `{{maxText}}`, 'mutedColor', 10) +
    label(width / 2, 96, `{{hint}}`, 'mutedColor', 10)
}


const alarmListProperties = [
  ...common,
  text('title', '标题', '实时告警'),
  text('levelLabel', '级别列名', '级别'),
  text('timeLabel', '时间列名', '时间'),
  text('pointLabel', '点位列名', '点位'),
  text('messageLabel', '内容列名', '内容'),
  text('level1', '第一行级别', '紧急'),
  color('levelColor1', '第一行颜色', '#e74c3c'),
  text('time1', '第一行时间', '10:05'),
  text('point1', '第一行点位', 'AI-203'),
  text('message1', '第一行内容', '密封温度超过上限'),
  text('level2', '第二行级别', '重要'),
  color('levelColor2', '第二行颜色', '#e6a23c'),
  text('time2', '第二行时间', '10:11'),
  text('point2', '第二行点位', 'FT-305'),
  text('message2', '第二行内容', '瞬时流量波动偏大'),
  text('level3', '第三行级别', '次要'),
  color('levelColor3', '第三行颜色', '#2f7cf6'),
  text('time3', '第三行时间', '10:18'),
  text('point3', '第三行点位', 'LT-402'),
  text('message3', '第三行内容', '液位接近低限'),
  text('level4', '第四行级别', '提示'),
  color('levelColor4', '第四行颜色', '#909399'),
  text('time4', '第四行时间', '10:24'),
  text('point4', '第四行点位', 'AI-101'),
  text('message4', '第四行内容', '压力恢复，等待确认')
]

const trendCardProperties = [
  ...common,
  text('title', '标题', '压力趋势'),
  text('seriesText', '曲线名称', '出口压力'),
  color('seriesColor', '曲线颜色', '#2f7cf6'),
  text('tick1', '刻度一', '10:00'),
  text('tick2', '刻度二', '10:05'),
  text('tick3', '刻度三', '10:10'),
  text('tick4', '刻度四', '10:15'),
  text('tick5', '刻度五', '10:20'),
  text('valueText', '读数', '0.72 MPa'),
  text('unit', '单位', '示例周期 20 分钟')
]

const gaugeCardProperties = [
  ...common,
  text('title', '标题', '压力仪表'),
  text('minText', '最小值', '0'),
  text('maxText', '最大值', '1.6'),
  number('percent', '指针百分比', 45),
  text('valueText', '读数', '0.72 MPa'),
  text('unit', '单位说明', '示例量程 0–1.6'),
  color('stateColor', '状态颜色', '#2f7cf6'),
  text('stateText', '状态文字', '正常')
]

const statusBoardProperties = [
  ...common,
  text('title', '标题', '设备状态灯'),
  text('name1', '设备一', '1# 示例设备'),
  text('state1', '状态一', '运行'),
  color('stateColor1', '状态色一', '#18a058'),
  text('name2', '设备二', '2# 示例设备'),
  text('state2', '状态二', '停止'),
  color('stateColor2', '状态色二', '#909399'),
  text('name3', '设备三', '3# 示例设备'),
  text('state3', '状态三', '运行'),
  color('stateColor3', '状态色三', '#18a058'),
  text('name4', '设备四', '4# 示例设备'),
  text('state4', '状态四', '预警'),
  color('stateColor4', '状态色四', '#e6a23c'),
  text('name5', '设备五', '5# 示例设备'),
  text('state5', '状态五', '运行'),
  color('stateColor5', '状态色五', '#18a058'),
  text('name6', '设备六', '6# 示例设备'),
  text('state6', '状态六', '故障'),
  color('stateColor6', '状态色六', '#e74c3c')
]

const processStripProperties = [
  ...common,
  text('title', '标题', '处理流程'),
  text('flow1', '流向一', '处理后'),
  text('flow2', '流向二', '达标排放'),
  text('node1', '节点一', '进水'),
  color('nodeColor1', '节点一颜色', '#2f7cf6'),
  color('nodeFill1', '节点一底色', '#eef5ff'),
  text('node2', '节点二', '反应'),
  color('nodeColor2', '节点二颜色', '#18a058'),
  color('nodeFill2', '节点二底色', '#eaf7f0'),
  text('node3', '节点三', '出水'),
  color('nodeColor3', '节点三颜色', '#e6a23c'),
  color('nodeFill3', '节点三底色', '#fff7e6')
]

const statCardProperties = [
  ...common,
  text('title', '标题', '今日产水量'),
  text('valueText', '数值', '1286'),
  text('unit', '单位', 'm³'),
  text('trendText', '环比文字', '↑ 12%'),
  color('trendColor', '环比颜色', '#18a058'),
  text('hint', '说明', '示例统计 · 数据源绑定后刷新')
]

const paginationBarProperties = [
  ...common,
  text('prevText', '上一页', '上一页'),
  text('pageText', '当前页', '1'),
  text('nextText', '下一页', '下一页'),
  text('totalText', '总条数', '共 128 条'),
  text('sizeText', '每页条数', '20 条/页')
]

const breadcrumbProperties = [
  ...common,
  text('crumb1', '层级一', '首页'),
  text('crumb2', '层级二', '设备管理'),
  text('crumb3', '层级三', '示例分区'),
  text('crumb4', '层级四', '示例设备')
]

const stepBarProperties = [
  ...common,
  text('title', '标题', '启停流程'),
  boolean('step1', '步骤一完成', true),
  boolean('step2', '步骤二完成', true),
  boolean('step3', '步骤三完成', false),
  boolean('step4', '步骤四完成', false),
  text('step1Text', '步骤一文字', '指令下发'),
  text('step2Text', '步骤二文字', '设备自检'),
  text('step3Text', '步骤三文字', '出口阀开启'),
  text('step4Text', '步骤四文字', '达到运行工况')
]

const progressCardProperties = [
  ...common,
  text('title', '标题', '滤芯寿命'),
  number('progress', '进度值', 68),
  text('percentText', '百分比', '68%'),
  text('hint', '说明', '剩余 32% · 预计 15 天后更换')
]

const alarmLegendProperties = [
  ...common,
  text('title', '标题', '报警等级说明'),
  text('level1', '等级一', '紧急'),
  color('levelColor1', '等级一颜色', '#e74c3c'),
  text('desc1', '等级一说明', '立即处置'),
  text('level2', '等级二', '重要'),
  color('levelColor2', '等级二颜色', '#e6a23c'),
  text('desc2', '等级二说明', '优先处置'),
  text('level3', '等级三', '次要'),
  color('levelColor3', '等级三颜色', '#2f7cf6'),
  text('desc3', '等级三说明', '按计划处理'),
  text('level4', '等级四', '提示'),
  color('levelColor4', '等级四颜色', '#909399'),
  text('desc4', '等级四说明', '记录观察')
]

const sliderFieldProperties = [
  ...common,
  text('title', '标题', '频率设定'),
  number('progress', '当前百分比', 60),
  text('valueText', '当前值', '30 Hz'),
  text('minText', '最小值', '0 Hz'),
  text('maxText', '最大值', '50 Hz'),
  text('hint', '说明', '拖动手柄或绑定外部值更新读数')
]

export const COMPOSITE_WIDGET_CODES = {
  devicePanel: 'composite-device-panel',
  deviceCard: 'composite-device-card',
  switchCard: 'composite-switch-card',
  startConditions: 'composite-start-conditions',
  parameterForm: 'composite-parameter-form',
  dataTable: 'composite-data-table',
  infoCard: 'composite-info-card',
  groupBox: 'composite-group-box',
  deviceList: 'composite-device-list',
  eventTimeline: 'composite-event-timeline',
  deviceProfile: 'composite-device-profile',
  collapsePanel: 'composite-collapse-panel',
  sectionHeader: 'composite-section-header',
  userCard: 'composite-user-card',
  alarmList: 'composite-alarm-list',
  trendCard: 'composite-trend-card',
  gaugeCard: 'composite-gauge-card',
  statusBoard: 'composite-status-board',
  processStrip: 'composite-process-strip',
  statCard: 'composite-stat-card',
  paginationBar: 'composite-pagination-bar',
  breadcrumb: 'composite-breadcrumb',
  stepBar: 'composite-step-bar',
  progressCard: 'composite-progress-card',
  alarmLegend: 'composite-alarm-legend',
  sliderField: 'composite-slider-field'
}

export const COMPOSITE_WIDGETS_PLUGIN = {
  id: 'composite-widgets',
  symbols: [
    symbol(COMPOSITE_WIDGET_CODES.devicePanel, '设备面板', 300, 200, devicePanel(), devicePanelProperties),
    symbol(COMPOSITE_WIDGET_CODES.deviceCard, '设备卡片', 300, 190, deviceCard(), deviceCardProperties),
    symbol(COMPOSITE_WIDGET_CODES.switchCard, '开关卡片', 300, 190, switchCard(), switchCardProperties),
    symbol(COMPOSITE_WIDGET_CODES.startConditions, '启动条件', 300, 200, startConditions(), startConditionProperties),
    symbol(COMPOSITE_WIDGET_CODES.parameterForm, '参数表单', 300, 220, parameterForm(), parameterFormProperties),
    symbol(COMPOSITE_WIDGET_CODES.dataTable, '数据表格', 400, 200, dataTable(), dataTableProperties),
    symbol(COMPOSITE_WIDGET_CODES.infoCard, '信息卡片', 300, 190, infoCard(), infoCardProperties),
    symbol(COMPOSITE_WIDGET_CODES.groupBox, '分组框', 300, 190, groupBox(), groupBoxProperties),
    symbol(COMPOSITE_WIDGET_CODES.deviceList, '设备列表', 300, 210, deviceList(), deviceListProperties),
    symbol(COMPOSITE_WIDGET_CODES.eventTimeline, '事件时间轴', 300, 220, eventTimeline(), timelineProperties),
    symbol(COMPOSITE_WIDGET_CODES.deviceProfile, '设备档案', 320, 190, deviceProfile(), deviceProfileProperties),
    symbol(COMPOSITE_WIDGET_CODES.collapsePanel, '折叠面板', 300, 210, collapsePanel(), collapseProperties),
    symbol(COMPOSITE_WIDGET_CODES.sectionHeader, '区块标题', 320, 52, sectionHeader(), sectionHeaderProperties),
    symbol(COMPOSITE_WIDGET_CODES.userCard, '用户卡片', 300, 110, userCard(), userCardProperties),
    symbol(COMPOSITE_WIDGET_CODES.alarmList, '告警列表', 400, 220, alarmList(), alarmListProperties),
    symbol(COMPOSITE_WIDGET_CODES.trendCard, '趋势卡片', 400, 220, trendCard(), trendCardProperties),
    symbol(COMPOSITE_WIDGET_CODES.gaugeCard, '仪表盘卡', 300, 220, gaugeCard(), gaugeCardProperties),
    symbol(COMPOSITE_WIDGET_CODES.statusBoard, '状态灯板', 320, 200, statusBoard(), statusBoardProperties),
    symbol(COMPOSITE_WIDGET_CODES.processStrip, '工艺流程条', 400, 140, processStrip(), processStripProperties),
    symbol(COMPOSITE_WIDGET_CODES.statCard, '统计卡', 300, 140, statCard(), statCardProperties),
    symbol(COMPOSITE_WIDGET_CODES.paginationBar, '分页条', 400, 52, paginationBar(), paginationBarProperties),
    symbol(COMPOSITE_WIDGET_CODES.breadcrumb, '面包屑', 360, 40, breadcrumb(), breadcrumbProperties),
    symbol(COMPOSITE_WIDGET_CODES.stepBar, '步骤条', 400, 90, stepBar(), stepBarProperties),
    symbol(COMPOSITE_WIDGET_CODES.progressCard, '进度卡', 300, 160, progressCard(), progressCardProperties),
    symbol(COMPOSITE_WIDGET_CODES.alarmLegend, '报警等级图例', 300, 120, alarmLegend(), alarmLegendProperties),
    symbol(COMPOSITE_WIDGET_CODES.sliderField, '参数滑块', 300, 110, sliderField(), sliderFieldProperties)
  ]
}
