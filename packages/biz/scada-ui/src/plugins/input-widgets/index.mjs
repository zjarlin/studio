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

/** 五角星：顶点在建模板时按角度算成常量（表达式白名单里没有 cos/sin）。
 *  `guard` 是可选的条件指令（如 `v-if="score >= 3"`），用来画「点亮 / 未点亮」两套星。 */
const star = (cx, cy, outer, inner, guard, fill) => {
  const points = []
  for (let index = 0; index < 10; index++) {
    const radius = index % 2 === 0 ? outer : inner
    const radian = ((index * 36 - 90) * Math.PI) / 180
    points.push(`${Math.round((cx + radius * Math.cos(radian)) * 100) / 100},${Math.round((cy + radius * Math.sin(radian)) * 100) / 100}`)
  }
  return `<polygon${guard ? ` ${guard}` : ''} points="${points.join(' ')}" ${paint('fill', fill)}/>`
}

/** 级联选择：折叠态。与普通下拉的区别是箭头前多一道竖分隔线，读成「多级下钻」。 */
function cascader() {
  return label(120, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 218, 26) +
    label(108, 43, `{{value}}`, 'textColor', 12) +
    line(204, 33, 204, 45, 'borderColor', 1) +
    path('M 211 37 l 5 5 l 5 -5', 'none', 'mutedColor', 1.6)
}

/** 级联面板：三列联级，每列各有一行选中（`pick1/2/3`），分隔线把三列切开。 */
function cascaderPanel() {
  const width = 360
  const height = 176
  const columns = [[4, 1, 'opt'], [122, 2, 'sub'], [240, 3, 'leaf']]
  const rows = [18, 52, 86, 120]
  return rect(0, 0, width, height, 'background', 8, 'borderColor', 1) +
    line(118, 10, 118, height - 10, 'borderColor', 1) +
    line(236, 10, 236, height - 10, 'borderColor', 1) +
    columns.map(([x, column, prefix]) =>
      rows.map((y, index) => {
        const n = index + 1
        // 选中序号先取整再夹到 1…4：越界或有小数时仍保留一行高亮，避免面板看起来「什么都没选」。
        const active = `Max(1, Min(4, Round(pick${column}))) === ${n}`
        return `<rect v-if="${active}" x="${x + 4}" y="${y - 14}" width="106" height="28" rx="5" ${paint('fill', '#eef4ff')}/>` +
          label(62 + x - 4, y + 5, `{{${prefix}${n}}}`, `${active} ? accentColor : textColor`, 10)
      }).join('')
    ).join('')
}

/** 树选择：顶部触发器 + 面板内六行（两级缩进），有子节点的行带展开箭头。 */
function treeSelect() {
  // 六行树：缩进 16 / 34 / 54 表示层级，`hasChild` 的行左侧带展开箭头。
  // 行距 26，第一行基线 56、最后一行 186，全部落在 196 高的图元内。
  const items = [
    [16, 1, true],
    [34, 2, true],
    [54, 3, false],
    [54, 4, false],
    [34, 5, true],
    [34, 6, false]
  ]
  return field(1, 1, 278, 28) +
    label(114, 19, `{{value}}`, 'textColor', 11) +
    path('M 252 12 l 5 5 l 5 -5', 'none', 'mutedColor', 1.6) +
    rect(1, 34, 278, 158, 'background', 0, 'borderColor', 1) +
    items.map(([x, n, hasChild], index) => {
      const y = 56 + index * 26
      // 选中节点先取整再夹到 1…6：越界时仍高亮首/末行，面板不会出现「无选中」的空白态。
      const active = `Max(1, Min(6, Round(active))) === ${n}`
      return `<rect v-if="${active}" x="6" y="${y - 16}" width="266" height="26" rx="5" ${paint('fill', '#eef4ff')}/>` +
        (hasChild ? path(`M ${x - 2} ${y - 4} l 4 4 l 4 -4`, 'none', 'mutedColor', 1.4) : '') +
        label(x + 44, y + 1, `{{item${n}}}`, `${active} ? accentColor : textColor`, 10)
    }).join('')
}

/** 穿梭框：左右两个列表 + 中间上下两个箭头，`moved` 决定有几项从左侧移到右侧。 */
function transfer() {
  const width = 420
  const height = 196
  const rows = [60, 90, 120]
  // 已移项数先取整再夹到 0…3：越界时两侧计数与可见行数才不会自相矛盾（如「共 -2 项」）。
  const moved = 'Max(0, Min(3, Round(moved)))'
  const left = rows.map((y, index) => {
    const n = index + 1
    return `<text v-if="${moved} < ${n}" x="86" y="${y}" font-size="10" ${paint('fill', 'textColor')}>{{l${n}}}</text>`
  }).join('')
  const right = rows.map((y, index) => {
    const n = index + 1
    return `<text v-if="${moved} >= ${n}" x="314" y="${y}" font-size="10" ${paint('fill', 'textColor')}>{{l${n}}}</text>`
  }).join('')
  // 两侧计数按同一份夹取后的 moved 求值：字符串拼接在白名单内，避免出现「已选 3 项却只画 1 行」。
  return rect(1, 1, 176, 194, 'background', 8, 'borderColor', 1) +
    rect(1, 1, 176, 26, '#f5f7fa', 8) +
    label(89, 18, `{{leftTitle}}`, 'mutedColor', 10) +
    label(89, 40, `{{'共 ' + (3 - (${moved})) + ' 项'}}`, 'mutedColor', 8) +
    left +
    rect(243, 1, 176, 194, 'background', 8, 'borderColor', 1) +
    rect(243, 1, 176, 26, '#f5f7fa', 8) +
    label(331, 18, `{{rightTitle}}`, 'mutedColor', 10) +
    label(331, 40, `{{'已选 ' + (${moved}) + ' 项'}}`, 'mutedColor', 8) +
    right +
    rect(190, 62, 40, 24, 'background', 5, 'borderColor', 1) +
    path('M 202 74 H 218 M 213 69 L 219 74 L 213 79', 'none', 'accentColor', 1.6) +
    rect(190, 104, 40, 24, 'background', 5, 'borderColor', 1) +
    path('M 218 116 H 202 M 207 111 L 201 116 L 207 121', 'none', 'mutedColor', 1.6)
}

/** 评分：五颗星，`score` 决定点亮几颗；点亮色走 `starColor` 参数，默认暖黄。 */
function rate() {
  const width = 240
  const height = 56
  const stars = [28, 60, 92, 124, 156]
  // 星数先取整再夹到 0…5：越界时保持「全灭 / 全亮」两端的稳定外观。
  const score = 'Max(0, Min(5, Round(score)))'
  return label(120, 14, `{{label}}`, 'mutedColor', 10) +
    stars.map((cx, index) => {
      const n = index + 1
      // 星形顶点在外圈 11、内圈 4.6 之间交替；点亮用 starColor，未点亮用浅灰。
      // 两枚星互斥：一枚在 score >= n 时出现，另一枚在 v-else 上，不会重叠也不会同时消失。
      return star(cx, 34, 11, 4.6, `v-if="(${score}) >= ${n}"`, 'starColor') +
        star(cx, 34, 11, 4.6, `v-else`, '#e4e7ed')
    }).join('') +
    label(206, 38, `{{scoreText}}`, 'textColor', 11)
}

/** 颜色选择：色块 + 十六进制值，色块直接用参数填色。 */
function colorPicker() {
  return label(120, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 178, 26) +
    rect(18, 32, 30, 14, 'swatch', 3, 'borderColor', 1) +
    label(120, 43, `{{value}}`, 'textColor', 12)
}

/** 文件拖拽：虚线框 + 云上传图标 + 主说明 + 格式说明。 */
function fileDrop() {
  return dashedBox(1, 1, 318, 118) +
    `<circle cx="160" cy="38" r="16" ${paint('fill', '#eef4ff')}/>` +
    path('M 160 30 V 46 M 154 36 L 160 30 L 166 36', 'none', 'accentColor', 1.8) +
    label(160, 78, `{{hint}}`, 'textColor', 11) +
    label(160, 98, `{{note}}`, 'mutedColor', 9)
}

/** 验证码：六个格子，`filled` 个已填格显示实心点，其余留空框；右侧是重发入口。 */
function codeInput() {
  const boxes = [11, 49, 87, 125, 163, 201]
  return label(140, 18, `{{label}}`, 'mutedColor', 10) +
    boxes.map((x, index) => {
      const n = index + 1
      return rect(x, 26, 32, 28, 'background', 4, 'borderColor', 1) +
        `<circle v-if="Max(0, Min(6, Round(filled))) >= ${n}" cx="${x + 16}" cy="40" r="4" ${paint('fill', 'textColor')}/>`
    }).join('') +
    label(268, 43, `{{resendText}}`, 'accentColor', 9)
}

/** 富文本壳：工具栏六个方钮 + 编辑区三行正文 + 底部字数。 */
function richText() {
  const width = 360
  const height = 168
  // 六个工具钮：加粗 / 斜体 / 下划线 / 项目符号 / 编号 / 链接，用字母代替图标。
  const tools = [14, 42, 70, 98, 126, 154]
  const glyphs = ['B', 'I', 'U', '•', '1.', '↗']
  return rect(1, 1, width - 2, height - 2, 'background', 6, 'borderColor', 1) +
    rect(1, 1, width - 2, 28, '#f8fafc', 6) +
    tools.map((x, index) =>
      rect(x, 6, 20, 18, 'background', 4, 'borderColor', 1) +
      label(x + 10, 19, glyphs[index], index < 3 ? 'textColor' : 'mutedColor', index < 3 ? 11 : 10)
    ).join('') +
    line(1, 29, width - 1, 29, 'borderColor', 1) +
    label(180, 56, `{{line1}}`, 'textColor', 11) +
    label(180, 80, `{{line2}}`, 'textColor', 11) +
    label(180, 104, `{{line3}}`, 'mutedColor', 11) +
    label(320, 158, `{{countText}}`, 'mutedColor', 9)
}

/** 公式输入：左侧 fx 徽标 + 单行表达式 + 底部语法提示。 */
function formulaInput() {
  return label(170, 16, `{{label}}`, 'mutedColor', 10) +
    rect(11, 26, 318, 40, '#fbfcfe', 5, 'borderColor', 1) +
    rect(17, 32, 26, 28, '#eef4ff', 4) +
    label(30, 51, 'fx', 'accentColor', 12) +
    label(184, 51, `{{expression}}`, 'textColor', 11) +
    label(170, 84, `{{hint}}`, 'mutedColor', 9)
}

/** 日期范围：起止两个输入框 + 中间连接符。 */
function dateRange() {
  const width = 300
  return label(150, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 120, 26) +
    label(71, 43, `{{start}}`, 'textColor', 11) +
    label(150, 43, '~', 'mutedColor', 11) +
    field(169, 26, 120, 26) +
    label(229, 43, `{{end}}`, 'textColor', 11)
}

/** 带单位输入：数值右对齐到单位格左侧，单位单独一格。 */
function unitInput() {
  const width = 240
  return label(120, 18, `{{label}}`, 'mutedColor', 10) +
    field(11, 26, 178, 26) +
    rect(149, 27, 39, 24, '#f5f7fa', 3) +
    label(108, 43, `{{value}}`, 'textColor', 12) +
    label(168, 43, `{{unit}}`, 'mutedColor', 10)
}

/** 数字键盘：顶部读数 + 3×4 按键（1…9、小数点、0、退格）。 */
function keypad() {
  const width = 240
  const height = 216
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '←']
  const cols = [10, 88, 166]
  const rows = [50, 92, 134, 176]
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    rect(10, 8, 220, 34, '#fbfcfe', 5, 'borderColor', 1) +
    label(120, 30, `{{value}}`, 'textColor', 14) +
    keys.map((key, index) => {
      const x = cols[index % 3]
      const y = rows[Math.floor(index / 3)]
      // 退格键用浅蓝底区分，其余是白底描边键。
      const danger = key === '←'
      return rect(x, y, 64, 34, danger ? '#eef4ff' : 'background', 5, 'borderColor', 1) +
        label(x + 32, y + 22, key, danger ? 'accentColor' : 'textColor', 13)
    }).join('')
}

/** IP 地址输入：四段等宽输入框 + 三个点分隔。 */
function ipInput() {
  const width = 320
  const segments = [11, 86, 161, 236]
  return label(160, 18, `{{label}}`, 'mutedColor', 10) +
    segments.map((x, index) => {
      const n = index + 1
      return field(x, 26, 62, 26) +
        label(x + 31, 43, `{{seg${n}}}`, 'textColor', 11) +
        (index < 3 ? label(x + 69, 43, '.', 'mutedColor', 12) : '')
    }).join('')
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
const cascaderProperties = [
  ...common,
  text('label', '字段名称', '所属区域'),
  text('value', '当前选项', '一期 / 泵房 / 1# 泵')
]
const cascaderPanelProperties = [
  ...common,
  text('opt1', '一级一', '一期'),
  text('opt2', '一级二', '二期'),
  text('opt3', '一级三', '三期'),
  text('opt4', '一级四', '公用'),
  text('sub1', '二级一', '泵房'),
  text('sub2', '二级二', '加药间'),
  text('sub3', '二级三', '沉淀池'),
  text('sub4', '二级四', '清水池'),
  text('leaf1', '三级一', '1# 泵'),
  text('leaf2', '三级二', '2# 泵'),
  text('leaf3', '三级三', '3# 泵'),
  text('leaf4', '三级四', '4# 泵'),
  number('pick1', '一级选中', 1),
  number('pick2', '二级选中', 1),
  number('pick3', '三级选中', 1)
]
const treeProperties = [
  ...common,
  text('value', '触发器显示值', '全部设备'),
  text('item1', '节点一', '全部设备'),
  text('item2', '节点二', '泵组'),
  text('item3', '节点三', '1# 泵'),
  text('item4', '节点四', '2# 泵'),
  text('item5', '节点五', '阀门组'),
  text('item6', '节点六', '仪表组'),
  number('active', '选中节点', 3)
]
const transferProperties = [
  ...common,
  text('leftTitle', '左栏标题', '可选字段'),
  text('rightTitle', '右栏标题', '已选字段'),
  text('l1', '字段一', '出口压力'),
  text('l2', '字段二', '瞬时流量'),
  text('l3', '字段三', '累计电量'),
  number('moved', '已移项数', 1)
]
const rateProperties = [
  ...common,
  text('label', '字段名称', '巡检评分'),
  number('score', '点亮星数', 3),
  text('scoreText', '分数文字', '3.0'),
  color('starColor', '点亮色', '#f5a623')
]
const colorProperties = [
  ...common,
  text('label', '字段名称', '曲线颜色'),
  color('swatch', '色块颜色', '#2f7cf6'),
  text('value', '色值文字', '#2F7CF6')
]
const dropProperties = [
  ...common,
  text('hint', '主说明', '把报表拖到这里'),
  text('note', '辅助说明', '支持 CSV / XLSX，单次不超过 20 MB')
]
const codeProperties = [
  ...common,
  text('label', '字段名称', '短信验证码'),
  number('filled', '已填格数', 3),
  text('resendText', '重发入口', '重新发送')
]
const richProperties = [
  ...common,
  text('line1', '第一行', '巡检结论：设备运行正常。'),
  text('line2', '第二行', '建议下月更换密封件。'),
  text('line3', '第三行', '处理人：值班员'),
  text('countText', '字数统计', '42/2000')
]
const formulaProperties = [
  ...common,
  text('label', '字段名称', '流量补偿公式'),
  text('expression', '表达式', '(F - F0) * K1 + T * K2'),
  text('hint', '语法提示', '变量取自点位编码，支持四则与括号')
]
const rangeProperties = [
  ...common,
  text('label', '字段名称', '统计区间'),
  text('start', '开始日期', '2026-11-01'),
  text('end', '结束日期', '2026-11-16')
]
const unitProperties = [
  ...common,
  text('label', '字段名称', '出口压力'),
  text('value', '数值', '0.72'),
  text('unit', '单位', 'MPa')
]
const keypadProperties = [
  ...common,
  text('value', '当前读数', '42.5')
]
const ipProperties = [
  ...common,
  text('label', '字段名称', '网关地址'),
  text('seg1', '第一段', '192'),
  text('seg2', '第二段', '168'),
  text('seg3', '第三段', '31'),
  text('seg4', '第四段', '182')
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
  formRow: 'input-form-row',
  cascader: 'input-cascader',
  cascaderPanel: 'input-cascader-panel',
  treeSelect: 'input-tree-select',
  transfer: 'input-transfer',
  rate: 'input-rate',
  colorPicker: 'input-color',
  fileDrop: 'input-file-drop',
  codeInput: 'input-code',
  richText: 'input-rich-text',
  formulaInput: 'input-formula',
  dateRange: 'input-date-range',
  unitInput: 'input-unit',
  keypad: 'input-keypad',
  ipInput: 'input-ip'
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
    input(INPUT_WIDGET_CODES.formRow, '表单行', 320, 44, formRow(), rowProperties),
    input(INPUT_WIDGET_CODES.cascader, '级联选择', 240, 58, cascader(), cascaderProperties),
    input(INPUT_WIDGET_CODES.cascaderPanel, '级联面板', 360, 176, cascaderPanel(), cascaderPanelProperties),
    input(INPUT_WIDGET_CODES.treeSelect, '树选择', 280, 196, treeSelect(), treeProperties),
    input(INPUT_WIDGET_CODES.transfer, '穿梭框', 420, 196, transfer(), transferProperties),
    input(INPUT_WIDGET_CODES.rate, '评分', 240, 56, rate(), rateProperties),
    input(INPUT_WIDGET_CODES.colorPicker, '颜色选择', 200, 58, colorPicker(), colorProperties),
    input(INPUT_WIDGET_CODES.fileDrop, '文件拖拽', 320, 120, fileDrop(), dropProperties),
    input(INPUT_WIDGET_CODES.codeInput, '验证码', 300, 58, codeInput(), codeProperties),
    input(INPUT_WIDGET_CODES.richText, '富文本壳', 360, 168, richText(), richProperties),
    input(INPUT_WIDGET_CODES.formulaInput, '公式输入', 340, 96, formulaInput(), formulaProperties),
    input(INPUT_WIDGET_CODES.dateRange, '日期范围', 300, 58, dateRange(), rangeProperties),
    input(INPUT_WIDGET_CODES.unitInput, '带单位输入', 240, 58, unitInput(), unitProperties),
    input(INPUT_WIDGET_CODES.keypad, '数字键盘', 240, 216, keypad(), keypadProperties),
    input(INPUT_WIDGET_CODES.ipInput, 'IP 地址输入', 320, 58, ipInput(), ipProperties)
  ]
}
