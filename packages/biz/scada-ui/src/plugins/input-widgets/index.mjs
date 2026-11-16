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

// 输入控件图元族：文本框、下拉、单选复选、滑块、日期时间、标签与上传框。
// 全部是纯模板几何——用户输入不进模板，值由节点 config 或运行态变量提供；
// 真实校验、提交与取数交给画布 eventBindings 或宿主表单组件。

/** 字段外框：浅底 + 1px 描边，所有输入控件共用同一套圆角与配色。 */
const field = (x, y, width, height) =>
  rect(x, y, width, height, '#fbfcfe', 4, 'borderColor', 1)

/** 虚线上传框：模板没有 stroke-dasharray，用短线段拼出四边虚线。 */
const dashedBox = (x, y, width, height) => {
  const dash = 7
  const step = 13
  const horizontal = []
  for (let dx = 0; dx + dash <= width; dx += step) {
    horizontal.push(rect(x + dx, y, Math.min(dash, width - dx), 1, 'borderColor'))
    horizontal.push(rect(x + dx, y + height - 1, Math.min(dash, width - dx), 1, 'borderColor'))
  }
  const vertical = []
  for (let dy = 0; dy + dash <= height; dy += step) {
    vertical.push(rect(x, y + dy, 1, Math.min(dash, height - dy), 'borderColor'))
    vertical.push(rect(x + width - 1, y + dy, 1, Math.min(dash, height - dy), 'borderColor'))
  }
  return horizontal.join('') + vertical.join('')
}

/** 单行文本输入：标题在上，输入框在下，值居中显示。 */
function textInput() {
  return label(130, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 238, 26) +
    label(130, 43, `{{value}}`, 'textColor', 12)
}

/** 多行文本：两行正文 + 右下角字数统计。 */
function textArea() {
  return label(150, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 278, 58) +
    label(150, 46, `{{line1}}`, 'textColor', 11) +
    label(150, 68, `{{line2}}`, 'textColor', 11) +
    label(268, 79, `{{countText}}`, 'mutedColor', 9)
}

/** 数字步进：左右各一枚减/加按钮，中间读数。 */
function numberInput() {
  return label(100, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 178, 26) +
    rect(11, 26, 24, 26, '#f5f7fa', 4, 'borderColor', 1) +
    path('M 19 39 H 27', 'none', 'mutedColor', 1.6) +
    rect(165, 26, 24, 26, '#f5f7fa', 4, 'borderColor', 1) +
    path('M 173 39 H 181 M 177 35 V 43', 'none', 'accentColor', 1.6) +
    label(100, 43, `{{value}}`, 'textColor', 12)
}

/** 下拉选择：折叠态，右侧向下箭头。 */
function selectInput() {
  return label(120, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 218, 26) +
    label(112, 43, `{{value}}`, 'textColor', 12) +
    path('M 210 37 l 5 5 l 5 -5', 'none', 'mutedColor', 1.6)
}

/** 下拉展开：触发器 + 三项候选，选中项带高亮底。 */
function selectList() {
  const rows = [64, 90, 116]
  return field(1, 1, 258, 30) +
    label(114, 21, `{{value}}`, 'textColor', 11) +
    path('M 228 13 l 5 5 l 5 -5', 'none', 'mutedColor', 1.6) +
    field(1, 38, 258, 84) +
    rows.map((y, index) => {
      const n = index + 1
      return `<rect v-if="selected === ${n}" x="7" y="${y - 17}" width="246" height="26" rx="4" ${paint('fill', '#eef4ff')}/>` +
        label(130, y, `{{option${n}}}`, `selected === ${n} ? accentColor : textColor`, 11)
    }).join('')
}

/** 单选组：三个圆点加文字，选中项圆环高亮并填内点。 */
function radioGroup() {
  const items = [[44, 78, 1], [144, 178, 2], [244, 278, 3]]
  return label(150, 18, `{{label}}`, 'mutedColor', 10) +
    items.map(([cx, tx, n]) => {
      const active = `radio === ${n}`
      return `<circle cx="${cx}" cy="40" r="7" ${paint('fill', 'background')} ${paint('stroke', `${active} ? accentColor : borderColor`)} stroke-width="1.4"/>` +
        `<circle v-if="${active}" cx="${cx}" cy="40" r="3.5" ${paint('fill', 'accentColor')}/>` +
        label(tx, 44, `{{option${n}}}`, `${active} ? accentColor : textColor`, 10)
    }).join('')
}

/** 复选组：两行两组方框，勾选态显示对勾。 */
function checkboxGroup() {
  const items = [[60, 98, 1, 38], [160, 198, 2, 38], [60, 98, 3, 64], [160, 198, 4, 64]]
  return label(150, 18, `{{label}}`, 'mutedColor', 10) +
    items.map(([bx, tx, n, y]) => {
      const active = `check${n}`
      return rect(bx, y, 12, 12, `${active} ? accentColor : '#fbfcfe'`, 2, `${active} ? accentColor : borderColor`, 1) +
        `<path v-if="${active}" d="M ${bx + 2.5} ${y + 6} l 2.6 2.6 l 4.4 -5" ${paint('fill', 'none')} ${paint('stroke', '#ffffff')} stroke-width="1.6"/>` +
        label(tx, y + 10, `{{option${n}}}`, 'textColor', 10)
    }).join('')
}

/** 开关行：左侧说明文字，右侧胶囊开关。 */
function switchRow() {
  return label(96, 29, `{{label}}`, 'textColor', 11) +
    rect(212, 17, 44, 18, "switchOn ? accentColor : '#dcdfe6'", 9) +
    `<circle :cx="switchOn ? 243 : 225" cy="26" r="7" fill="#ffffff"/>`
}

/** 滑块行：轨道 + 已选进度 + 手柄 + 当前值，进度按 0–100 收敛。 */
function sliderRow() {
  const ratio = 'Max(0, Min(100, percent))'
  return label(150, 18, `{{label}}`, 'mutedColor', 10) +
    rect(30, 40, 240, 6, '#e4e7ed', 3) +
    // 进度条宽度必须走 :width 绑定；写成静态属性会被当成字符串字面量，宽度恒为 0。
    `<rect x="30" y="40" :width="240 * ${ratio} / 100" height="6" rx="3" ${paint('fill', 'accentColor')}/>` +
    `<circle :cx="30 + 240 * ${ratio} / 100" cy="43" r="7" ${paint('fill', 'background')} ${paint('stroke', 'accentColor')} stroke-width="2"/>` +
    label(150, 64, `{{valueText}}`, 'textColor', 11)
}

/** 搜索框：胶囊底 + 放大镜 + 占位文字。 */
function searchInput() {
  return rect(1, 1, 258, 38, 'background', 19, 'borderColor', 1) +
    `<circle cx="30" cy="19" r="6" ${paint('fill', 'none')} ${paint('stroke', 'mutedColor')} stroke-width="1.8"/>` +
    path('M 34.5 23.5 L 39 28', 'none', 'mutedColor', 1.8) +
    label(126, 24, `{{placeholder}}`, 'mutedColor', 11)
}

/** 日期选择：输入框 + 日历图标。 */
function dateInput() {
  return label(100, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 178, 26) +
    label(92, 43, `{{value}}`, 'textColor', 12) +
    rect(164, 32, 14, 13, 'none', 2, 'mutedColor', 1.4) +
    line(164, 36, 178, 36, 'mutedColor', 1.4) +
    line(168, 30, 168, 33, 'mutedColor', 1.4) +
    line(174, 30, 174, 33, 'mutedColor', 1.4)
}

/** 时间选择：输入框 + 表盘图标。 */
function timeInput() {
  return label(100, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 178, 26) +
    label(92, 43, `{{value}}`, 'textColor', 12) +
    `<circle cx="171" cy="39" r="7" ${paint('fill', 'none')} ${paint('stroke', 'mutedColor')} stroke-width="1.4"/>` +
    path('M 171 35 V 39 H 174', 'none', 'mutedColor', 1.4)
}

/** 密码框：等距圆点代表已输入，右侧显示切换图标。 */
function passwordInput() {
  const dots = [40, 56, 72, 88, 104, 120, 136, 152]
  return label(130, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 238, 26) +
    dots.map(cx => dot(cx, 39, 'textColor', 3)).join('') +
    // 眼睛：上下两段弧 + 瞳孔，比单个圆环更易读成「显示口令」。
    path('M 214 39 Q 222 31 230 39 Q 222 47 214 39 Z', 'none', 'mutedColor', 1.4) +
    `<circle cx="222" cy="39" r="2.6" ${paint('fill', 'mutedColor')}/>`
}

/** 标签输入：三枚已选标签 + 右侧添加入口。 */
function tagInput() {
  const chips = [[20, 51, 1], [88, 119, 2], [156, 187, 3]]
  return label(150, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 278, 26) +
    chips.map(([x, tx, n]) =>
      rect(x, 31, 62, 16, '#eef4ff', 8) + label(tx, 43, `{{tag${n}}}`, 'accentColor', 10)
    ).join('') +
    label(248, 43, `{{addText}}`, 'mutedColor', 10)
}

/** 上传框：虚线框 + 上传图标 + 两条说明。 */
function uploadBox() {
  return dashedBox(1, 1, 298, 98) +
    `<circle cx="150" cy="34" r="13" ${paint('fill', '#eef4ff')} ${paint('stroke', 'none')}/>` +
    path('M 150 28 V 40 M 145 33 L 150 28 L 155 33', 'none', 'accentColor', 1.8) +
    label(150, 66, `{{hint}}`, 'textColor', 11) +
    label(150, 84, `{{note}}`, 'mutedColor', 9)
}

/** 表单行：一行三列（名称 / 值 / 单位），用于参数表逐行堆叠。 */
function formRow() {
  return rect(1, 1, 318, 42, 'background', 6, 'borderColor', 1) +
    label(72, 26, `{{label}}`, 'mutedColor', 11) +
    label(170, 26, `{{value}}`, 'textColor', 12) +
    label(272, 26, `{{unit}}`, 'mutedColor', 10)
}

const textProperties = [
  ...common,
  text('label', '字段名称', '设备名称'),
  text('value', '显示值', '1# 示例设备')
]
const areaProperties = [
  ...common,
  text('label', '字段名称', '运行备注'),
  text('line1', '第一行', '本次巡检未发现异常。'),
  text('line2', '第二行', '下次保养计划在 12 月。'),
  text('countText', '字数统计', '0/200')
]
const numberProperties = [
  ...common,
  text('label', '字段名称', '设定频率'),
  text('value', '显示值', '45.0')
]
const selectProperties = [
  ...common,
  text('label', '字段名称', '运行模式', '内容'),
  text('value', '当前选项', '自动')
]
const listProperties = [
  ...common,
  text('label', '字段名称', '运行模式'),
  text('value', '触发器显示值', '自动'),
  text('option1', '选项一', '自动'),
  text('option2', '选项二', '手动'),
  text('option3', '选项三', '检修'),
  number('selected', '选中项序号', 1)
]
const radioProperties = [
  ...common,
  text('label', '字段名称', '控制方式'),
  text('option1', '选项一', '就地'),
  text('option2', '选项二', '远程'),
  text('option3', '选项三', '停用'),
  number('radio', '选中项序号', 2)
]
const checkboxProperties = [
  ...common,
  text('label', '字段名称', '允许操作'),
  text('option1', '选项一', '远程启停'),
  text('option2', '选项二', '参数修改'),
  text('option3', '选项三', '报警确认'),
  text('option4', '选项四', '数据导出'),
  boolean('check1', '勾选一', true),
  boolean('check2', '勾选二', false),
  boolean('check3', '勾选三', true),
  boolean('check4', '勾选四', false)
]
const switchProperties = [
  ...common,
  text('label', '说明文字', '启用远程控制'),
  boolean('switchOn', '开关状态', true)
]
const sliderProperties = [
  ...common,
  text('label', '字段名称', '开度设定'),
  number('percent', '百分比', 62),
  text('valueText', '当前值', '62 %')
]
const searchProperties = [
  ...common,
  text('placeholder', '占位提示', '搜索设备或点位')
]
const dateProperties = [
  ...common,
  text('label', '字段名称', '投运日期'),
  text('value', '显示值', '2026-11-16')
]
const timeProperties = [
  ...common,
  text('label', '字段名称', '开始时间'),
  text('value', '显示值', '08:30')
]
const passwordProperties = [
  ...common,
  text('label', '字段名称', '操作口令')
]
const tagProperties = [
  ...common,
  text('label', '字段名称', '关联标签'),
  text('tag1', '标签一', '一期'),
  text('tag2', '标签二', '主泵'),
  text('tag3', '标签三', '高压'),
  text('addText', '添加入口', '+ 添加')
]
const uploadProperties = [
  ...common,
  text('hint', '主说明', '点击或拖拽文件到此处'),
  text('note', '辅助说明', '支持 PDF / PNG，单个不超过 5 MB')
]
const rowProperties = [
  ...common,
  text('label', '参数名称', '出口压力'),
  text('value', '参数值', '0.72'),
  text('unit', '单位', 'MPa')
]

const input = (id, name, width, height, source, properties) =>
  createSymbol({ category: '输入', id, name, width, height, source, properties })

export const INPUT_WIDGET_CODES = {
  textInput: 'input-text',
  textArea: 'input-textarea',
  numberInput: 'input-number',
  selectInput: 'input-select',
  selectList: 'input-select-list',
  radioGroup: 'input-radio-group',
  checkboxGroup: 'input-checkbox-group',
  switchRow: 'input-switch-row',
  sliderRow: 'input-slider-row',
  searchInput: 'input-search',
  dateInput: 'input-date',
  timeInput: 'input-time',
  passwordInput: 'input-password',
  tagInput: 'input-tags',
  uploadBox: 'input-upload',
  formRow: 'input-form-row'
}

export const INPUT_WIDGETS_PLUGIN = {
  id: 'input-widgets',
  symbols: [
    input(INPUT_WIDGET_CODES.textInput, '文本输入', 260, 58, textInput(), textProperties),
    input(INPUT_WIDGET_CODES.textArea, '多行文本', 300, 110, textArea(), areaProperties),
    input(INPUT_WIDGET_CODES.numberInput, '数字步进', 200, 58, numberInput(), numberProperties),
    input(INPUT_WIDGET_CODES.selectInput, '下拉选择', 240, 58, selectInput(), selectProperties),
    input(INPUT_WIDGET_CODES.selectList, '下拉展开', 260, 124, selectList(), listProperties),
    input(INPUT_WIDGET_CODES.radioGroup, '单选组', 300, 62, radioGroup(), radioProperties),
    input(INPUT_WIDGET_CODES.checkboxGroup, '复选组', 300, 86, checkboxGroup(), checkboxProperties),
    input(INPUT_WIDGET_CODES.switchRow, '开关行', 300, 48, switchRow(), switchProperties),
    input(INPUT_WIDGET_CODES.sliderRow, '滑块行', 300, 70, sliderRow(), sliderProperties),
    input(INPUT_WIDGET_CODES.searchInput, '搜索框', 260, 40, searchInput(), searchProperties),
    input(INPUT_WIDGET_CODES.dateInput, '日期选择', 200, 58, dateInput(), dateProperties),
    input(INPUT_WIDGET_CODES.timeInput, '时间选择', 200, 58, timeInput(), timeProperties),
    input(INPUT_WIDGET_CODES.passwordInput, '密码框', 260, 58, passwordInput(), passwordProperties),
    input(INPUT_WIDGET_CODES.tagInput, '标签输入', 300, 62, tagInput(), tagProperties),
    input(INPUT_WIDGET_CODES.uploadBox, '上传框', 300, 100, uploadBox(), uploadProperties),
    input(INPUT_WIDGET_CODES.formRow, '表单行', 320, 44, formRow(), rowProperties)
  ]
}
