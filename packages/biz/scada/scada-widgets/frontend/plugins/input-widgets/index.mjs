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

// ---------- 第三批：字段形态补足（12） ----------

/** 字段标题：统一 10px 灰字，基线固定在框上方 14px。 */
const caption = (cx, content = `{{label}}`) => label(cx, 14, content, 'mutedColor', 10)

/** 紧凑输入：单行「名称 | 值」，用于表格行内与窄栏，不占独立标题行。 */
function compactInput() {
  return field(1, 1, 166, 30) +
    label(30, 20, `{{label}}`, 'mutedColor', 10) +
    line(72, 7, 72, 25, 'borderColor', 1) +
    label(120, 20, `{{value}}`, 'textColor', 11)
}

/** 前缀输入：框内左侧固定前缀（符号 / 编号），右侧是值。 */
function prefixInput() {
  return caption(120) +
    field(11, 22, 218, 22) +
    rect(11, 22, 28, 22, '#f5f7fa', 4, 'borderColor', 1) +
    label(25, 37, `{{prefix}}`, 'accentColor', 11) +
    label(132, 37, `{{value}}`, 'textColor', 11)
}

/** 后缀输入：单位放在右侧灰格，值靠左，避免读数被单位挤到边上。 */
function suffixInput() {
  return caption(120) +
    field(11, 22, 218, 22) +
    rect(187, 22, 42, 22, '#f5f7fa', 4, 'borderColor', 1) +
    label(208, 37, `{{unit}}`, 'mutedColor', 10) +
    label(100, 37, `{{value}}`, 'textColor', 11)
}

/** 可清除输入：框内右侧有清除按钮，表示「已填值且可一键清空」。 */
function clearInput() {
  return caption(120) +
    field(11, 22, 218, 22) +
    label(110, 37, `{{value}}`, 'textColor', 11) +
    `<circle cx="205" cy="33" r="6" ${paint('fill', '#e4e7ed')}/>` +
    path('M 202.5 30.5 L 207.5 35.5 M 207.5 30.5 L 202.5 35.5', 'none', '#909399', 1.2)
}

/** 只读输入：灰底 + 左侧锁，文字仍是正常深色（能读、不能改）。 */
function readonlyInput() {
  return caption(120) +
    rect(11, 22, 218, 22, '#f5f7fa', 4, 'borderColor', 1) +
    // 锁：锁体 + 锁梁。灰底灰梁表示「锁着」，与禁用态的灰字区分。
    rect(20, 31, 9, 8, 'none', 1.5, 'mutedColor', 1.2) +
    path('M 21.5 31 V 28.5 A 2.8 2.8 0 0 1 27.5 28.5 V 31', 'none', 'mutedColor', 1.2) +
    // 值用主文字色：只读是「能读不能改」，靠灰底和锁区分，不用灰字（那是禁用态）。
    label(130, 37, `{{value}}`, 'textColor', 11)
}

/** 禁用输入：更浅的灰底 + 灰字 + 右侧「禁用」小胶囊，与只读态区分开。 */
function disabledInput() {
  return caption(120) +
    rect(11, 22, 218, 22, '#f0f2f5', 4, 'borderColor', 1) +
    label(104, 37, `{{value}}`, 'mutedColor', 11) +
    rect(170, 27, 34, 12, '#e4e7ed', 6) +
    label(187, 36, `{{tagText}}`, '#909399', 8)
}

/** 错误输入：红色描边 + 右侧感叹号 + 框下错误提示，三处同时红才不会被读成「聚焦」。 */
function errorInput() {
  return caption(120) +
    rect(11, 22, 218, 22, '#fbfcfe', 4, '#e74c3c', 1.2) +
    label(112, 37, `{{value}}`, 'textColor', 11) +
    `<circle cx="205" cy="33" r="7" ${paint('fill', '#e74c3c')}/>` +
    label(205, 37, '!', '#ffffff', 11) +
    label(120, 55, `{{errorText}}`, '#e74c3c', 9)
}

/** 必填输入：框内左侧一枚红点，不依赖标签长度（星号跟着文字走会错位）。 */
function requiredInput() {
  return caption(120) +
    field(11, 22, 218, 22) +
    label(22, 38, '＊', '#e74c3c', 12) +
    label(132, 37, `{{value}}`, 'textColor', 11)
}

/** 帮助提示输入：标题行右侧问号 + 框下灰色提示，用于需要口径说明的参数。 */
function helpInput() {
  return label(112, 14, `{{label}}`, 'mutedColor', 10) +
    `<circle cx="196" cy="14" r="6" ${paint('fill', 'none')} ${paint('stroke', 'mutedColor')} stroke-width="1.2"/>` +
    label(196, 18, '?', 'mutedColor', 8) +
    field(11, 22, 218, 22) +
    label(120, 37, `{{value}}`, 'textColor', 11) +
    label(120, 55, `{{hint}}`, 'mutedColor', 9)
}

/** 限长输入：右下角字数统计，超限时由宿主改 `limitText` 与文字色，本插件只画读数。 */
function limitInput() {
  return caption(120) +
    field(11, 22, 218, 22) +
    label(120, 36, `{{value}}`, 'textColor', 11) +
    label(200, 55, `{{limitText}}`, 'mutedColor', 9)
}

/** 行内编辑：单元格本身就是输入框，右侧铅笔表示「点这里改」。 */
function inlineInput() {
  return rect(1, 1, 198, 30, 'background', 4, 'borderColor', 1) +
    label(88, 20, `{{value}}`, 'textColor', 11) +
    path('M 172 21 L 180 13 L 183 16 L 175 24 Z', 'none', 'mutedColor', 1.4)
}

/** 占位输入：没有标题行，框里只有灰色占位提示，用于表头已知的密集表单。 */
function placeholderInput() {
  return field(1, 1, 238, 30) +
    label(120, 20, `{{placeholder}}`, 'mutedColor', 11)
}

// ---------- 第四批：候选与选择（10） ----------

/** 多选下拉：框内两枚已选标签 + 「+N」计数 + 展开箭头。 */
function multiSelect() {
  return field(1, 1, 278, 42) +
    rect(8, 10, 66, 22, '#eef4ff', 11) +
    label(41, 25, `{{chip1}}`, 'accentColor', 10) +
    rect(80, 10, 66, 22, '#eef4ff', 11) +
    label(113, 25, `{{chip2}}`, 'accentColor', 10) +
    rect(152, 10, 36, 22, '#f5f7fa', 11) +
    label(170, 25, `{{moreText}}`, 'mutedColor', 10) +
    path('M 250 18 l 5 5 l 5 -5', 'none', 'mutedColor', 1.6)
}

/** 搜索建议：输入框 + 三条候选，第一条高亮表示「回车即选中」。 */
function suggestInput() {
  return field(1, 1, 258, 32) +
    label(96, 21, `{{value}}`, 'textColor', 11) +
    path('M 232 13 l 5 5 l 5 -5', 'none', 'mutedColor', 1.6) +
    rect(1, 38, 258, 92, 'background', 6, 'borderColor', 1) +
    rect(7, 45, 246, 26, '#eef4ff', 4) +
    label(130, 62, `{{suggest1}}`, 'accentColor', 10) +
    label(130, 88, `{{suggest2}}`, 'textColor', 10) +
    label(130, 114, `{{suggest3}}`, 'textColor', 10)
}

/** 自动补全：输入框 + 下方补全条，右侧 `Tab` 提示键盘操作。 */
function autocompleteInput() {
  return field(1, 1, 258, 30) +
    label(80, 20, `{{value}}`, 'textColor', 11) +
    label(236, 20, 'Tab', 'mutedColor', 8) +
    rect(1, 36, 258, 34, 'background', 6, 'borderColor', 1) +
    label(124, 57, `{{suggestion}}`, 'accentColor', 10) +
    label(240, 57, '↵', 'mutedColor', 9)
}

/** 选项卡片：三张互斥卡片，选中那张换浅蓝底 + 强调色描边 + 实心单选点。 */
function optionCard() {
  // 选中序号先取整再夹到 1…3：越界时高亮末张卡，避免三张卡全灭看起来像「没加载」。
  const pick = 'Max(1, Min(3, Round(pick)))'
  return [[4, 1], [104, 2], [204, 3]].map(([x, n]) => {
    const active = `(${pick}) === ${n}`
    return rect(x, 6, 92, 72, `${active} ? '#eef4ff' : background`, 8, `${active} ? accentColor : borderColor`, 1.4) +
      `<circle cx="${x + 46}" cy="18" r="5" ${paint('fill', 'background')} ${paint('stroke', `${active} ? accentColor : borderColor`)} stroke-width="1.2"/>` +
      `<circle v-if="${active}" cx="${x + 46}" cy="18" r="2.6" ${paint('fill', 'accentColor')}/>` +
      label(x + 46, 40, `{{opt${n}}}`, `${active} ? accentColor : textColor`, 11) +
      label(x + 46, 58, `{{sub${n}}}`, 'mutedColor', 9)
  }).join('')
}

/** 标签云：两行可选标签，选中那枚实心强调色，用于多条件筛选。 */
function tagCloud() {
  const rows = [
    [[8, 64, 1], [78, 72, 2], [156, 56, 3]],
    [[8, 72, 4], [86, 64, 5], [156, 64, 6]]
  ]
  const ys = [28, 52]
  // 选中序号同样先取整再夹到 1…6：越界时高亮首/末枚，不会六枚全灭。
  const picked = 'Max(1, Min(6, Round(picked)))'
  return rows.map((row, rowIndex) =>
    row.map(([x, w, n]) => {
      const active = `(${picked}) === ${n}`
      return rect(x, ys[rowIndex], w, 20, `${active} ? accentColor : background`, 10, `${active} ? accentColor : borderColor`, 1) +
        label(x + w / 2, ys[rowIndex] + 14, `{{t${n}}}`, `${active} ? '#ffffff' : textColor`, 10)
    }).join('')
  ).join('')
}

/** 分段滑块：轨道分四档，手柄只停在整档刻度上，下方是档位读数。 */
function segmentedSlider() {
  const ticks = [24, 87, 150, 213, 276]
  const step = 'Max(0, Min(4, Round(step)))'
  return label(150, 12, `{{label}}`, 'mutedColor', 10) +
    rect(24, 26, 252, 6, '#e4e7ed', 3) +
    `<rect x="24" y="26" :width="252 * (${step}) / 4" height="6" rx="3" ${paint('fill', 'accentColor')}/>` +
    ticks.map((x, index) =>
      `<circle cx="${x}" cy="29" r="3" fill="#ffffff" stroke="#c8c9cc" stroke-width="1"/>` +
      label(x, 52, ['0', '25', '50', '75', '100'][index], 'mutedColor', 9)
    ).join('') +
    `<circle :cx="24 + 252 * (${step}) / 4" cy="29" r="8" ${paint('fill', 'background')} ${paint('stroke', 'accentColor')} stroke-width="2"/>`
}

/** 双滑块：区间高亮 + 两枚手柄；读数固定放在两端，避免两值相等时文字互压。 */
function rangeDual() {
  const low = 'Max(0, Min(100, Min(low, high)))'
  const high = 'Max(0, Min(100, Max(low, high)))'
  const x1 = `24 + 252 * (${low}) / 100`
  const x2 = `24 + 252 * (${high}) / 100`
  return label(150, 12, `{{label}}`, 'mutedColor', 10) +
    rect(24, 30, 252, 6, '#e4e7ed', 3) +
    `<rect :x="${x1}" y="30" :width="(${x2}) - (${x1})" height="6" rx="3" ${paint('fill', 'accentColor')}/>` +
    `<circle :cx="${x1}" cy="33" r="8" ${paint('fill', 'background')} ${paint('stroke', 'accentColor')} stroke-width="2"/>` +
    `<circle :cx="${x2}" cy="33" r="8" ${paint('fill', 'background')} ${paint('stroke', 'accentColor')} stroke-width="2"/>` +
    label(44, 52, `{{lowText}}`, 'textColor', 10) +
    label(256, 52, `{{highText}}`, 'textColor', 10)
}

/** 半星：把五角星按竖轴切开，取左半段做多边形（模板没有 clip，只能自己算顶点）。 */
const starHalf = (cx, cy, outer, inner, guard, fill) => {
  const points = []
  for (let index = 0; index < 10; index++) {
    const radius = index % 2 === 0 ? outer : inner
    const radian = ((index * 36 - 90) * Math.PI) / 180
    points.push([cx + radius * Math.cos(radian), cy + radius * Math.sin(radian)])
  }
  // 逐边裁剪到半平面 x <= cx：保留内侧顶点，跨越边界时补交点。
  const clipped = []
  for (let index = 0; index < points.length; index++) {
    const [x1, y1] = points[index]
    const [x2, y2] = points[(index + 1) % points.length]
    const inside1 = x1 <= cx
    if (inside1) clipped.push(`${Math.round(x1 * 100) / 100},${Math.round(y1 * 100) / 100}`)
    if (inside1 !== (x2 <= cx)) {
      const t = (cx - x1) / (x2 - x1)
      clipped.push(`${cx},${Math.round((y1 + (y2 - y1) * t) * 100) / 100}`)
    }
  }
  return `<polygon${guard ? ` ${guard}` : ''} points="${clipped.join(' ')}" ${paint('fill', fill)}/>`
}

/** 半星评分：底星全灰，点亮到整星的位置再叠一枚半星，`score` 允许 .5。 */
function starHalfInput() {
  const stars = [28, 60, 92, 124, 156]
  const score = 'Max(0, Min(5, score))'
  return label(120, 14, `{{label}}`, 'mutedColor', 10) +
    stars.map((cx, index) => {
      const n = index + 1
      return star(cx, 34, 11, 4.6, '', '#e4e7ed') +
        star(cx, 34, 11, 4.6, `v-if="(${score}) >= ${n}"`, 'starColor') +
        starHalf(cx, 34, 11, 4.6, `v-if="(${score}) >= ${n - 0.5} && (${score}) < ${n}"`, 'starColor')
    }).join('') +
    label(206, 38, `{{scoreText}}`, 'textColor', 11)
}

/** 开关列表：三行开关，每行各自独立，用于「批量启用」这类成组开关。 */
function toggleList() {
  const rows = [[1, 17], [2, 48], [3, 79]]
  const keys = ['t1', 't2', 't3']
  return rect(1, 1, 298, 94, 'background', 6, 'borderColor', 1) +
    line(1, 32, 299, 32, 'borderColor', 1) +
    line(1, 63, 299, 63, 'borderColor', 1) +
    rows.map(([n, cy]) =>
      label(90, cy + 4, `{{${keys[n - 1]}}}`, 'textColor', 10) +
      rect(248, cy - 8, 36, 16, `s${n} ? accentColor : '#dcdfe6'`, 8) +
      `<circle :cx="s${n} ? 276 : 258" cy="${cy}" r="6" fill="#ffffff"/>`
    ).join('')
}

/** 复选卡片：两枚可多选的卡片，勾选态换浅蓝底 + 实心方框。 */
function checkCard() {
  return [[6, 1], [154, 2]].map(([x, n]) => {
    const active = `c${n}`
    return rect(x, 6, 140, 52, `${active} ? '#eef4ff' : background`, 8, `${active} ? accentColor : borderColor`, 1.2) +
      rect(x + 10, 14, 14, 14, `${active} ? accentColor : background`, 3, `${active} ? accentColor : borderColor`, 1) +
      `<path v-if="${active}" d="M ${x + 13} ${21} l 2.6 2.6 l 4.6 -5.2" ${paint('fill', 'none')} ${paint('stroke', '#ffffff')} stroke-width="1.6"/>` +
      label(x + 78, 26, `{{opt${n}}}`, 'textColor', 11) +
      label(x + 78, 42, `{{hint${n}}}`, 'mutedColor', 9)
  }).join('')
}

// ---------- 第五批：日期与数值（8） ----------

/** 月份选择：只有年月，右侧日历图标（无日格）。 */
function monthInput() {
  return caption(100) +
    field(11, 22, 178, 22) +
    label(88, 37, `{{value}}`, 'textColor', 11) +
    rect(164, 27, 14, 12, 'none', 2, 'mutedColor', 1.2) +
    line(164, 31, 178, 31, 'mutedColor', 1.2) +
    line(168, 25, 168, 28, 'mutedColor', 1.2) +
    line(174, 25, 174, 28, 'mutedColor', 1.2)
}

/** 周选择：左右翻周箭头夹住「年-W周」，与月份选择区分开。 */
function weekInput() {
  return caption(100) +
    field(11, 22, 178, 22) +
    path('M 24 33 l -4 4 l 4 4', 'none', 'mutedColor', 1.4) +
    path('M 176 33 l 4 4 l -4 4', 'none', 'mutedColor', 1.4) +
    label(100, 37, `{{value}}`, 'textColor', 11)
}

/** 时间范围：两个时间框 + 中间连接符，各自带表盘。 */
function timeRange() {
  return caption(130) +
    field(11, 22, 110, 22) +
    label(66, 37, `{{start}}`, 'textColor', 11) +
    `<circle cx="105" cy="33" r="6" fill="none" stroke="#909399" stroke-width="1.2"/>` +
    path('M 105 30 V 33 H 108', 'none', 'mutedColor', 1.2) +
    label(130, 37, '~', 'mutedColor', 11) +
    field(139, 22, 110, 22) +
    label(194, 37, `{{end}}`, 'textColor', 11) +
    `<circle cx="233" cy="33" r="6" fill="none" stroke="#909399" stroke-width="1.2"/>` +
    path('M 233 30 V 33 H 236', 'none', 'mutedColor', 1.2)
}

/** 日期时间：一个框里同时给日期与时刻，右侧日历 + 表盘两枚图标。 */
function dateTimeInput() {
  return caption(120) +
    field(11, 22, 218, 22) +
    label(96, 37, `{{value}}`, 'textColor', 11) +
    rect(180, 27, 13, 12, 'none', 2, 'mutedColor', 1.2) +
    line(180, 31, 193, 31, 'mutedColor', 1.2) +
    `<circle cx="207" cy="33" r="6.5" fill="none" stroke="#909399" stroke-width="1.2"/>` +
    path('M 207 29.5 V 33 H 210', 'none', 'mutedColor', 1.2)
}

/** 时长输入：时 / 分 / 秒三段，段内右侧带单位，中间冒号分隔。 */
function durationInput() {
  const boxes = [11, 88, 165]
  const values = ['hText', 'mText', 'sText']
  const units = ['时', '分', '秒']
  return caption(120) +
    boxes.map((x, index) =>
      field(x, 22, 64, 22) +
      label(x + 24, 37, `{{${values[index]}}}`, 'textColor', 11) +
      label(x + 50, 37, units[index], 'mutedColor', 8)
    ).join('') +
    label(81, 37, ':', 'mutedColor', 11) +
    label(158, 37, ':', 'mutedColor', 11)
}

/** 数值范围：上下限两个框 + 右侧单位，用于「报警区间」这类成对阈值。 */
function numberRange() {
  return caption(140) +
    field(11, 22, 110, 22) +
    label(66, 37, `{{lowText}}`, 'textColor', 11) +
    label(131, 37, '~', 'mutedColor', 11) +
    field(150, 22, 76, 22) +
    label(188, 37, `{{highText}}`, 'textColor', 11) +
    label(258, 37, `{{unit}}`, 'mutedColor', 9)
}

/** 百分比输入：框内进度底衬跟着读数走，一眼看出「填了多少」。 */
function percentInput() {
  return caption(100) +
    field(11, 22, 178, 22) +
    `<rect x="11" y="22" :width="178 * Max(0, Min(100, percent)) / 100" height="22" rx="4" fill="rgba(47,124,246,0.18)"/>` +
    label(92, 37, `{{value}}`, 'textColor', 11) +
    label(170, 37, '%', 'mutedColor', 10)
}

/** 竖向步进：读数左侧、上下箭头右侧，适合紧凑的参数行。 */
function stepperVertical() {
  return caption(80) +
    field(11, 22, 118, 22) +
    label(70, 37, `{{value}}`, 'textColor', 11) +
    rect(131, 22, 26, 22, '#f5f7fa', 4, 'borderColor', 1) +
    // 上下两枚三角各自独立：共用顶点会拼成一个菱形，读不出「加 / 减」方向。
    `<polygon points="144,24 149,31 139,31" fill="#909399"/>` +
    `<polygon points="144,42 149,35 139,35" fill="#909399"/>`
}

// ---------- 第六批：专业输入（7） ----------

/** 坐标输入：X / Y 两个框，各自带轴标，用于点位定位与图纸坐标。 */
function coordinateInput() {
  return caption(150) +
    field(11, 22, 130, 22) +
    label(26, 37, 'X', 'mutedColor', 10) +
    label(80, 37, `{{xText}}`, 'textColor', 11) +
    field(155, 22, 130, 22) +
    label(170, 37, 'Y', 'mutedColor', 10) +
    label(224, 37, `{{yText}}`, 'textColor', 11)
}

/** 点位选择：井号徽标 + 位号，右侧展开箭头。 */
function pointPicker() {
  return caption(150) +
    field(11, 22, 278, 22) +
    rect(18, 27, 16, 12, '#eef4ff', 3) +
    label(26, 37, '#', 'accentColor', 9) +
    label(160, 37, `{{value}}`, 'textColor', 11) +
    path('M 262 31 l 5 5 l 5 -5', 'none', 'mutedColor', 1.6)
}

/** 设备选择：机柜图标 + 设备名 + 右侧在线状态点。 */
function devicePicker() {
  return caption(140) +
    field(11, 22, 258, 22) +
    rect(18, 27, 14, 12, 'none', 2, 'accentColor', 1.2) +
    line(18, 31, 32, 31, 'accentColor', 1) +
    label(140, 37, `{{value}}`, 'textColor', 11) +
    dot(252, 33, 'okColor', 4)
}

/** 标签选择：已选标签 + 展开箭头，外形与「标签输入」的区别是多了下拉语义。 */
function tagSelect() {
  return caption(150) +
    field(11, 22, 278, 26) +
    rect(18, 27, 58, 16, '#eef4ff', 8) +
    label(47, 39, `{{tag1}}`, 'accentColor', 9) +
    rect(82, 27, 52, 16, '#eef4ff', 8) +
    label(108, 39, `{{tag2}}`, 'accentColor', 9) +
    path('M 262 31 l 5 5 l 5 -5', 'none', 'mutedColor', 1.6)
}

/** 表达式构造：变量 / 运算符 / 数值三段拼装，右侧给出等号与结果位。 */
function expressionInput() {
  return rect(11, 18, 80, 26, '#fbfcfe', 4, 'borderColor', 1) +
    label(51, 35, `{{variable}}`, 'textColor', 10) +
    rect(99, 18, 50, 26, '#fbfcfe', 4, 'borderColor', 1) +
    label(124, 35, `{{operator}}`, 'accentColor', 11) +
    rect(157, 18, 80, 26, '#fbfcfe', 4, 'borderColor', 1) +
    label(197, 35, `{{operand}}`, 'textColor', 10) +
    label(247, 35, '=', 'mutedColor', 11) +
    rect(259, 18, 50, 26, '#f5f7fa', 4, 'borderColor', 1) +
    label(284, 35, `{{result}}`, 'textColor', 10) +
    label(160, 58, `{{hint}}`, 'mutedColor', 9)
}

/** 脚本输入：左侧行号槽 + 三行代码，`状态` 行用灰字表示注释。 */
function scriptInput() {
  const lines = [[1, `{{line1}}`, 'textColor'], [2, `{{line2}}`, 'textColor'], [3, `{{line3}}`, 'mutedColor']]
  return rect(1, 1, 338, 118, 'background', 6, 'borderColor', 1) +
    rect(1, 1, 30, 118, '#f5f7fa', 6) +
    line(31, 1, 31, 119, 'borderColor', 1) +
    label(170, 14, `{{label}}`, 'mutedColor', 10) +
    lines.map(([n, content, fill], index) =>
      label(16, 40 + index * 26, `${n}`, 'mutedColor', 9) +
      label(190, 40 + index * 26, content, fill, 10)
    ).join('') +
    label(316, 110, `{{countText}}`, 'mutedColor', 9)
}

/** 参数矩阵：左列行头 + 三个列头 + 3×3 个输入格，用于配方与班次参数表。 */
function matrixInput() {
  const cols = [58, 142, 226]
  const rows = [40, 74, 108]
  const rowHeads = [`{{r1}}`, `{{r2}}`, `{{r3}}`]
  const colHeads = [`{{c1}}`, `{{c2}}`, `{{c3}}`]
  return rect(1, 1, 318, 138, 'background', 6, 'borderColor', 1) +
    label(28, 22, `{{corner}}`, 'mutedColor', 9) +
    cols.map((x, index) => label(x + 38, 22, colHeads[index], 'mutedColor', 9)).join('') +
    rows.map((y, rowIndex) =>
      label(28, y + 17, rowHeads[rowIndex], 'textColor', 10) +
      cols.map((x, colIndex) =>
        rect(x, y, 76, 26, '#fbfcfe', 3, 'borderColor', 1) +
        label(x + 38, y + 17, `{{v${rowIndex + 1}${colIndex + 1}}}`, 'textColor', 10)
      ).join('')
    ).join('')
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


const compactProperties = [
  ...common,
  text('label', '字段名称', '运行模式'),
  text('value', '显示值', '自动')
]
const prefixProperties = [
  ...common,
  text('label', '字段名称', '设备编号'),
  text('prefix', '前缀', 'No.'),
  text('value', '显示值', 'A-01')
]
const suffixProperties = [
  ...common,
  text('label', '字段名称', '出口压力'),
  text('value', '显示值', '0.72'),
  text('unit', '单位', 'MPa')
]
const clearProperties = [
  ...common,
  text('label', '字段名称', '设备名称'),
  text('value', '显示值', '1# 泵')
]
const readonlyProperties = [
  ...common,
  text('label', '字段名称', '累计运行'),
  text('value', '显示值', '1280 h')
]
const disabledProperties = [
  ...common,
  text('label', '字段名称', '出厂编号'),
  text('value', '显示值', 'SN-0001'),
  text('tagText', '状态标签', '锁定')
]
const errorProperties = [
  ...common,
  text('label', '字段名称', '设定值'),
  text('value', '显示值', '120'),
  text('errorText', '错误提示', '超出 0–100 范围')
]
const requiredProperties = [
  ...common,
  text('label', '字段名称', '设备名称'),
  text('value', '显示值', '2# 泵')
]
const helpProperties = [
  ...common,
  text('label', '字段名称', '反洗周期'),
  text('value', '显示值', '24'),
  text('hint', '说明文字', '单位：小时，按运行累计')
]
const limitProperties = [
  ...common,
  text('label', '字段名称', '巡检说明'),
  text('value', '显示值', '运行正常'),
  text('limitText', '字数统计', '12/50')
]
const inlineProperties = [
  ...common,
  text('value', '显示值', '值班员')
]
const placeholderProperties = [
  ...common,
  text('placeholder', '占位提示', '输入设备名称')
]

const multiSelectProperties = [
  ...common,
  text('chip1', '已选一', '进水'),
  text('chip2', '已选二', '加药'),
  text('moreText', '更多计数', '+3')
]
const suggestProperties = [
  ...common,
  text('value', '输入值', '加'),
  text('suggest1', '候选一', '加药泵'),
  text('suggest2', '候选二', '加药间'),
  text('suggest3', '候选三', '加药罐')
]
const autocompleteProperties = [
  ...common,
  text('value', '输入值', '回流'),
  text('suggestion', '补全项', '回流泵')
]
const optionCardProperties = [
  ...common,
  text('opt1', '卡片一标题', '手动'),
  text('opt2', '卡片二标题', '自动'),
  text('opt3', '卡片三标题', '检修'),
  text('sub1', '卡片一说明', '就地操作'),
  text('sub2', '卡片二说明', '远程控制'),
  text('sub3', '卡片三说明', '禁止操作'),
  number('pick', '选中卡片', 2)
]
const tagCloudProperties = [
  ...common,
  text('t1', '标签一', '进水'),
  text('t2', '标签二', '出水'),
  text('t3', '标签三', '加药'),
  text('t4', '标签四', '回流'),
  text('t5', '标签五', '补水'),
  text('t6', '标签六', '排泥'),
  // 选中序号是数值：先取整再夹到 1…6，越界时高亮末枚而不是六枚全灭。
  number('picked', '选中标签序号', 2)
]
const segmentedProperties = [
  ...common,
  text('label', '字段名称', '加药档位'),
  number('step', '所在档位 0–4', 2)
]
const rangeDualProperties = [
  ...common,
  text('label', '字段名称', '报警区间'),
  number('low', '下限百分比', 20),
  number('high', '上限百分比', 80),
  text('lowText', '下限读数', '20 %'),
  text('highText', '上限读数', '80 %')
]
const starHalfProperties = [
  ...common,
  text('label', '字段名称', '巡检评分'),
  number('score', '评分 0–5（含半星）', 3.5),
  text('scoreText', '分数文字', '3.5'),
  color('starColor', '点亮色', '#f5a623')
]
const toggleListProperties = [
  ...common,
  text('t1', '第一行文字', '远程启停'),
  text('t2', '第二行文字', '参数修改'),
  text('t3', '第三行文字', '报警确认'),
  boolean('s1', '第一行开关', true),
  boolean('s2', '第二行开关', false),
  boolean('s3', '第三行开关', true)
]
const checkCardProperties = [
  ...common,
  text('opt1', '卡片一标题', '远程启停'),
  text('opt2', '卡片二标题', '参数修改'),
  text('hint1', '卡片一说明', '允许中控下发'),
  text('hint2', '卡片二说明', '允许修改设定值'),
  boolean('c1', '卡片一勾选', true),
  boolean('c2', '卡片二勾选', false)
]

const monthProperties = [
  ...common,
  text('label', '字段名称', '统计月份'),
  text('value', '显示值', '2026-11')
]
const weekProperties = [
  ...common,
  text('label', '字段名称', '统计周'),
  text('value', '显示值', '2026-W46')
]
const timeRangeProperties = [
  ...common,
  text('label', '字段名称', '班次时段'),
  text('start', '开始时间', '08:00'),
  text('end', '结束时间', '20:00')
]
const dateTimeProperties = [
  ...common,
  text('label', '字段名称', '投运时间'),
  text('value', '显示值', '2026-11-16 08:30')
]
const durationProperties = [
  ...common,
  text('label', '字段名称', '运行时长'),
  text('hText', '小时', '02'),
  text('mText', '分钟', '15'),
  text('sText', '秒', '40')
]
const numberRangeProperties = [
  ...common,
  text('label', '字段名称', '报警区间'),
  text('lowText', '下限读数', '0.3'),
  text('highText', '上限读数', '0.9'),
  text('unit', '单位', 'MPa')
]
const percentProperties = [
  ...common,
  text('label', '字段名称', '开度设定'),
  text('value', '显示值', '62'),
  number('percent', '百分比 0–100', 62)
]
const stepperVerticalProperties = [
  ...common,
  text('label', '字段名称', '设定值'),
  text('value', '显示值', '45.0')
]

const coordinateProperties = [
  ...common,
  text('label', '字段名称', '点位坐标'),
  text('xText', 'X 值', '128.5'),
  text('yText', 'Y 值', '256.0')
]
const pointProperties = [
  ...common,
  text('label', '字段名称', '关联点位'),
  text('value', '显示值', '1# 泵出口压力')
]
const deviceProperties = [
  ...common,
  text('label', '字段名称', '关联设备'),
  text('value', '显示值', '1# 泵'),
  // 在线点要能单独改色：绿点表示在线，灰点表示离线，由宿主按设备状态切换。
  color('okColor', '在线色', '#18a058')
]
const tagSelectProperties = [
  ...common,
  text('label', '字段名称', '关联标签'),
  text('tag1', '标签一', '一期'),
  text('tag2', '标签二', '主泵')
]
const expressionProperties = [
  ...common,
  text('variable', '变量', '流量'),
  text('operator', '运算符', '+'),
  text('operand', '数值', '10'),
  text('result', '结果', '0.85'),
  text('hint', '说明文字', '变量取自点位编码')
]
const scriptProperties = [
  ...common,
  text('label', '字段名称', '巡检定时代码'),
  text('line1', '第一行', 'set(开度, 60)'),
  text('line2', '第二行', 'wait(500)'),
  text('line3', '第三行', '# 结束'),
  text('countText', '行数统计', '3 行')
]
const matrixProperties = [
  ...common,
  text('corner', '左上角标题', '参数'),
  text('c1', '列一', '一班'),
  text('c2', '列二', '二班'),
  text('c3', '列三', '三班'),
  text('r1', '行一', '给定频率'),
  text('r2', '行二', '加药量'),
  text('r3', '行三', '反洗周期'),
  text('v11', '一列一行', '45.0'),
  text('v12', '二列一行', '46.5'),
  text('v13', '三列一行', '44.0'),
  text('v21', '一列二行', '12'),
  text('v22', '二列二行', '11'),
  text('v23', '三列三行', '13'),
  text('v31', '一列三行', '24'),
  text('v32', '二列三行', '24'),
  text('v33', '三列三行', '20')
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
  ipInput: 'input-ip',
  compactInput: 'input-compact',
  prefixInput: 'input-prefix',
  suffixInput: 'input-suffix',
  clearInput: 'input-clear',
  readonlyInput: 'input-readonly',
  disabledInput: 'input-disabled',
  errorInput: 'input-error',
  requiredInput: 'input-required',
  helpInput: 'input-help',
  limitInput: 'input-limit',
  inlineInput: 'input-inline',
  placeholderInput: 'input-placeholder',
  multiSelect: 'input-multi-select',
  suggestInput: 'input-suggest',
  autocompleteInput: 'input-autocomplete',
  optionCard: 'input-option-card',
  tagCloud: 'input-tag-cloud',
  segmentedSlider: 'input-segmented-slider',
  rangeDual: 'input-range-dual',
  starHalfInput: 'input-star-half',
  toggleList: 'input-toggle-list',
  checkCard: 'input-check-card',
  monthInput: 'input-month',
  weekInput: 'input-week',
  timeRange: 'input-time-range',
  dateTimeInput: 'input-datetime',
  durationInput: 'input-duration',
  numberRange: 'input-number-range',
  percentInput: 'input-percent',
  stepperVertical: 'input-stepper-vertical',
  coordinateInput: 'input-coordinate',
  pointPicker: 'input-point-picker',
  devicePicker: 'input-device-picker',
  tagSelect: 'input-tag-select',
  expressionInput: 'input-expression',
  scriptInput: 'input-script',
  matrixInput: 'input-matrix'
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
    input(INPUT_WIDGET_CODES.ipInput, 'IP 地址输入', 320, 58, ipInput(), ipProperties),
    input(INPUT_WIDGET_CODES.compactInput, '紧凑输入', 168, 32, compactInput(), compactProperties),
    input(INPUT_WIDGET_CODES.prefixInput, '前缀输入', 240, 52, prefixInput(), prefixProperties),
    input(INPUT_WIDGET_CODES.suffixInput, '后缀输入', 240, 52, suffixInput(), suffixProperties),
    input(INPUT_WIDGET_CODES.clearInput, '可清除输入', 240, 52, clearInput(), clearProperties),
    input(INPUT_WIDGET_CODES.readonlyInput, '只读输入', 240, 52, readonlyInput(), readonlyProperties),
    input(INPUT_WIDGET_CODES.disabledInput, '禁用输入', 240, 52, disabledInput(), disabledProperties),
    input(INPUT_WIDGET_CODES.errorInput, '错误输入', 240, 64, errorInput(), errorProperties),
    input(INPUT_WIDGET_CODES.requiredInput, '必填输入', 240, 52, requiredInput(), requiredProperties),
    input(INPUT_WIDGET_CODES.helpInput, '带说明输入', 240, 64, helpInput(), helpProperties),
    input(INPUT_WIDGET_CODES.limitInput, '限长输入', 240, 64, limitInput(), limitProperties),
    input(INPUT_WIDGET_CODES.inlineInput, '行内编辑', 200, 32, inlineInput(), inlineProperties),
    input(INPUT_WIDGET_CODES.placeholderInput, '占位输入', 240, 32, placeholderInput(), placeholderProperties),
    input(INPUT_WIDGET_CODES.multiSelect, '多选下拉', 280, 44, multiSelect(), multiSelectProperties),
    input(INPUT_WIDGET_CODES.suggestInput, '搜索建议', 260, 132, suggestInput(), suggestProperties),
    input(INPUT_WIDGET_CODES.autocompleteInput, '自动补全', 260, 72, autocompleteInput(), autocompleteProperties),
    input(INPUT_WIDGET_CODES.optionCard, '选项卡片', 300, 84, optionCard(), optionCardProperties),
    input(INPUT_WIDGET_CODES.tagCloud, '标签云', 240, 80, tagCloud(), tagCloudProperties),
    input(INPUT_WIDGET_CODES.segmentedSlider, '分段滑块', 300, 60, segmentedSlider(), segmentedProperties),
    input(INPUT_WIDGET_CODES.rangeDual, '双滑块区间', 300, 60, rangeDual(), rangeDualProperties),
    input(INPUT_WIDGET_CODES.starHalfInput, '半星评分', 240, 56, starHalfInput(), starHalfProperties),
    input(INPUT_WIDGET_CODES.toggleList, '开关列表', 300, 96, toggleList(), toggleListProperties),
    input(INPUT_WIDGET_CODES.checkCard, '复选卡片', 300, 64, checkCard(), checkCardProperties),
    input(INPUT_WIDGET_CODES.monthInput, '月份选择', 200, 52, monthInput(), monthProperties),
    input(INPUT_WIDGET_CODES.weekInput, '周选择', 200, 52, weekInput(), weekProperties),
    input(INPUT_WIDGET_CODES.timeRange, '时间范围', 260, 52, timeRange(), timeRangeProperties),
    input(INPUT_WIDGET_CODES.dateTimeInput, '日期时间', 240, 52, dateTimeInput(), dateTimeProperties),
    input(INPUT_WIDGET_CODES.durationInput, '时长输入', 240, 52, durationInput(), durationProperties),
    input(INPUT_WIDGET_CODES.numberRange, '数值范围', 270, 52, numberRange(), numberRangeProperties),
    input(INPUT_WIDGET_CODES.percentInput, '百分比输入', 200, 52, percentInput(), percentProperties),
    input(INPUT_WIDGET_CODES.stepperVertical, '竖向步进', 160, 52, stepperVertical(), stepperVerticalProperties),
    input(INPUT_WIDGET_CODES.coordinateInput, '坐标输入', 300, 52, coordinateInput(), coordinateProperties),
    input(INPUT_WIDGET_CODES.pointPicker, '点位选择', 300, 52, pointPicker(), pointProperties),
    input(INPUT_WIDGET_CODES.devicePicker, '设备选择', 280, 52, devicePicker(), deviceProperties),
    input(INPUT_WIDGET_CODES.tagSelect, '标签选择', 300, 56, tagSelect(), tagSelectProperties),
    input(INPUT_WIDGET_CODES.expressionInput, '表达式构造', 320, 66, expressionInput(), expressionProperties),
    input(INPUT_WIDGET_CODES.scriptInput, '脚本输入', 340, 120, scriptInput(), scriptProperties),
    input(INPUT_WIDGET_CODES.matrixInput, '参数矩阵', 320, 140, matrixInput(), matrixProperties)
  ]
}
