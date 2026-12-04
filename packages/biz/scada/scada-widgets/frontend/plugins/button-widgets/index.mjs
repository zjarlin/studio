import {
  color,
  common,
  createSymbol,
  dot,
  label,
  line,
  paint,
  path,
  polar,
  rect,
  round2,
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

/** 复位按钮：描边 + 「回到起点」箭头（起点竖线 + 向左箭头），与旋转类的刷新按钮区分开。 */
function resetButton() {
  const width = 108
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'none', 6, 'borderColor', 1) +
    path('M 20 11 V 21', 'none', 'accentColor', 1.8) +
    path('M 34 16 H 22 M 27 11 L 22 16 L 27 21', 'none', 'accentColor', 1.8) +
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


// ---------- 第二批：面板操作件与常用图标按钮 ----------

/** 双轴文字：x 与 y 都可能随状态变化（按钮在「常态 / 确认态」之间改变分段宽度）。 */
const dynText = (xExpr, yExpr, content, fill = 'textColor', size = 11) =>
  `<text :x="${xExpr}" :y="${yExpr}" font-size="${size}" ${paint('fill', fill)}>${content}</text>`

/** 电源按钮：圆盘 + 电源符号（缺口圆弧 + 竖线），启停一体的主操作。 */
function powerButton() {
  const size = 84
  // 缺口朝上：从 -26° 顺时针绕到 +26°，large-arc=1 才画成 308° 的大弧。
  // 缺口开在 y≈16，竖线从 7 画到 21：竖线只穿过缺口，不顶到弧线上。
  const [ax, ay] = polar(42, 36, 20, -26)
  const [bx, by] = polar(42, 36, 20, 26)
  return `<circle cx="42" cy="36" r="30" ${paint('fill', "on ? okColor : '#3f4650'")} ${paint('stroke', "on ? okColor : '#2f353d'")} stroke-width="2"/>` +
    path(`M ${ax} ${ay} A 20 20 0 1 0 ${bx} ${by}`, 'none', '#ffffff', 2.8) +
    line(42, 7, 42, 21, '#ffffff', 2.8) +
    label(42, 80, `{{on ? onText : offText}}`, 'textColor', 10)
}

/**
 * 启停双按钮：同一时刻只有一枚「可点」。
 * 停机时启动键是实心绿、停止键退成浅灰；运行中反过来，停止键实心红、启动键退灰。
 * 这样面板上一眼能看出「现在该按哪个」，而不是两枚都亮着。
 */
function startStopButton() {
  const width = 132
  const height = 84
  return plate(4, 4, width - 8, 36, "running ? '#f5f7fa' : okColor", "running ? borderColor : okColor") +
    label(width / 2, 27, `{{startText}}`, "running ? mutedColor : '#ffffff'", 12) +
    plate(4, 44, width - 8, 36, "running ? stopColor : '#f5f7fa'", "running ? stopColor : borderColor") +
    label(width / 2, 67, `{{stopText}}`, "running ? '#ffffff' : mutedColor", 12)
}

/** 带灯按钮：整块按钮是灯罩，内嵌一颗状态灯珠；点亮时罩体与灯珠一起亮。 */
function illuminatedButton() {
  const width = 156
  const height = 48
  // 灯珠必须落在罩体内部（罩体到 155），否则会漂在按钮外面像两枚独立图元。
  return plate(1, 1, width - 2, height - 2, "lit ? lightColor : background", "lit ? lightColor : borderColor") +
    label(68, 29, `{{label}}`, "lit ? '#ffffff' : textColor", 11) +
    `<circle cx="130" cy="24" r="10" ${paint('fill', "lit ? '#ffffff' : '#c8c9cc'")} ${paint('stroke', "lit ? 'rgba(255,255,255,0.6)' : borderColor")} stroke-width="1.4"/>`
}

/** 双行按钮：主文字 + 副说明，副说明用浅色小字，避免和主文字抢注意力。 */
function twoLineButton() {
  const width = 140
  const height = 52
  return plate(1, 1, width - 2, height - 2) +
    label(width / 2, 24, `{{label}}`, '#ffffff', 12) +
    label(width / 2, 41, `{{hint}}`, '#dce6f5', 9)
}

/** 胶囊按钮：半圆角，适合放在搜索框或表单行尾。 */
function pillButton() {
  const width = 128
  const height = 36
  return rect(2, 2, width - 4, height - 4, 'accentColor', 16) +
    label(width / 2, 23, `{{label}}`, '#ffffff', 12)
}

/** 扁平文字按钮：无底板，只有文字，用于表格行内与卡片角落。 */
function flatButton() {
  const width = 96
  const height = 32
  return label(width / 2, 20, `{{label}}`, 'accentColor', 12)
}

/** 描边按钮：白底 + 强调色细边，与实心按钮并排当作次要动作。 */
function outlineButton() {
  const width = 104
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'background', 6, 'accentColor', 1.2) +
    label(width / 2, 21, `{{label}}`, 'accentColor', 11)
}

/** 分体按钮：主段与右侧箭头段是两块独立按键，中间留缝（用缝区分联动的下拉按钮）。 */
function splitButton() {
  const width = 148
  const height = 34
  return rect(2, 2, 100, height - 4, 'accentColor', 6) +
    label(52, 22, `{{label}}`, '#ffffff', 11) +
    rect(106, 2, 40, height - 4, 'accentColor', 6) +
    path('M 120 15 l 6 6 l 6 -6', 'none', '#ffffff', 1.6)
}

/** 操作卡片按钮：图标 + 标题 + 副标题，用于首页的大号入口。 */
function actionTileButton() {
  const width = 168
  const height = 84
  return plate(1, 1, width - 2, height - 2) +
    `<circle cx="38" cy="42" r="18" ${paint('fill', 'accentColor')}/>` +
    // 文档图标：三条横线，最后一条短一截
    path('M 31 34 H 45 M 31 42 H 45 M 31 50 H 39', 'none', '#ffffff', 1.8) +
    label(112, 38, `{{label}}`, '#ffffff', 12) +
    label(112, 56, `{{hint}}`, '#dce6f5', 9)
}

/** 二次确认按钮：单击后切到「确认 / 取消」两段，危险动作的第一步。 */
function confirmButton() {
  const width = 188
  const height = 40
  return plate(1, 1, width - 2, height - 2, 'stopColor') +
    // 确认态才出现的竖线，把危险动作与撤销动作分开。
    `<line v-if="confirming" x1="96" y1="8" x2="96" y2="32" ${paint('stroke', '#ffffff')} stroke-width="1.2"/>` +
    dynText('confirming ? 48 : 94', 26, '{{confirming ? confirmText : label}}', '#ffffff', 11) +
    `<text v-if="confirming" x="139" y="26" font-size="11" ${paint('fill', '#ffffff')}>{{cancelText}}</text>`
}

/** 禁用按钮：灰底灰字，用来说明「当前不可操作」而不是隐藏按钮。 */
function disabledButton() {
  const width = 104
  const height = 32
  return rect(1, 1, width - 2, height - 2, '#f5f7fa', 6, 'borderColor', 1) +
    label(width / 2, 21, `{{label}}`, 'mutedColor', 11)
}

/** 图标按钮组：一排四枚等宽图标，替代「工具条」里带底板的格子。 */
function iconClusterButton() {
  const width = 184
  const height = 44
  const cells = [4, 49, 94, 139]
  return cells.map((x) =>
    `<rect x="${x}" y="4" width="40" height="36" rx="5" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="1"/>`
  ).join('') +
    // 第一格：加号
    path('M 18 22 H 30 M 24 16 V 28', 'none', 'accentColor', 1.8) +
    // 第二格：三横列表
    path('M 62 17 H 76 M 62 22 H 76 M 62 27 H 70', 'none', 'textColor', 1.6) +
    // 第三格：下载箭头 + 托盘
    path('M 114 16 V 26 M 109 22 L 114 27 L 119 22 M 107 30 H 121', 'none', 'textColor', 1.6) +
    // 第四格：垃圾桶（危险色单独给参数）
    path('M 152 18 H 166 M 155 18 V 28 H 163 V 18 M 157 15 H 161', 'none', 'stopColor', 1.5)
}

/** 长按确认按钮：按下时底部进度条增长，到 100% 才下发命令。 */
function holdButton() {
  const width = 136
  const height = 38
  return plate(1, 1, width - 2, height - 2) +
    // 按压图标：指尖一个圆点，下面接一支向下的箭头（长按 = 持续施压）。
    `<circle cx="26" cy="10" r="3.2" ${paint('fill', '#ffffff')}/>` +
    path('M 26 14.5 V 22 M 22 18.5 L 26 22.5 L 30 18.5', 'none', '#ffffff', 1.9) +
    label(84, 16, `{{label}}`, '#ffffff', 11) +
    // 进度条宽度按 percent 线性增长；0 时宽度为 0，画面上不留残影。
    `<rect x="1" y="29" :width="${width - 2} * Max(0, Min(100, percent)) / 100" height="5" rx="2" ${paint('fill', 'okColor')}/>`
}

/** 返回按钮：左箭头 + 文字，用于弹窗与二级页面的头部。 */
function backButton() {
  const width = 104
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'none', 6, 'borderColor', 1) +
    path('M 40 16 H 26 M 26 16 L 32 10 M 26 16 L 32 22', 'none', 'accentColor', 1.8) +
    label(70, 21, `{{label}}`, 'textColor', 11)
}

/** 关闭按钮：圆形 ×，放在弹窗右上角。 */
function closeButton() {
  const size = 34
  return `<circle cx="17" cy="17" r="15" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="1.4"/>` +
    path('M 12 12 L 22 22 M 22 12 L 12 22', 'none', 'textColor', 1.6)
}


// ---------- 第三批：控制/命令类操作按钮 ----------

/** 虚线框：模板没有 stroke-dasharray，只能把边框拆成一段段短线拼出来。 */
const dashedRect = (x, y, width, height, stroke = 'borderColor', width1 = 1, dash = 6, gap = 5) => {
  const lines = []
  const run = (x1, y1, x2, y2, length) => {
    for (let offset = 0; offset < length; offset += dash + gap) {
      const end = Math.min(offset + dash, length)
      const ratio1 = offset / length
      const ratio2 = end / length
      lines.push(line(
        round2(x1 + (x2 - x1) * ratio1), round2(y1 + (y2 - y1) * ratio1),
        round2(x1 + (x2 - x1) * ratio2), round2(y1 + (y2 - y1) * ratio2),
        stroke, width1
      ))
    }
  }
  run(x, y, x + width, y, width)
  run(x + width, y, x + width, y + height, height)
  run(x + width, y + height, x, y + height, width)
  run(x, y + height, x, y, height)
  return lines.join('')
}

/** 图标堆叠按钮：图标在上、文字在下，适合窄栏里的功能入口。 */
function iconStackButton() {
  const width = 76
  const height = 66
  return plate(1, 1, width - 2, height - 2) +
    `<circle cx="38" cy="24" r="14" ${paint('fill', '#ffffff')}/>` +
    path('M 32 24 H 44 M 38 18 V 30', 'none', 'accentColor', 2) +
    label(38, 52, `{{label}}`, '#ffffff', 11)
}

/** 上下步进按钮：一对箭头夹一个读数，用于位号设定值的粗调。 */
function spinButton() {
  const width = 44
  const height = 72
  return rect(4, 2, 36, 22, 'background', 5, 'borderColor', 1) +
    `<polygon points="22,8 29,17 15,17" fill="#2f7cf6"/>` +
    label(22, 37, `{{value}}`, 'textColor', 11) +
    rect(4, 44, 36, 22, 'background', 5, 'borderColor', 1) +
    `<polygon points="22,60 29,51 15,51" fill="#2f7cf6"/>`
}

/** 播放控制组：上一 / 播放 / 下一三枚圆按钮，媒体与回放场景共用。 */
function mediaButton() {
  const width = 132
  const height = 40
  // 上一首是「竖线在左、三角朝左」，下一首反过来；竖线一旦压到三角上就变成乱码一笔。
  return `<circle cx="24" cy="20" r="14" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="1.4"/>` +
    path('M 20 13 V 27', 'none', 'textColor', 1.8) +
    `<polygon points="31,13 22,20 31,27" fill="#303133"/>` +
    `<circle cx="66" cy="20" r="16" ${paint('fill', 'accentColor')}/>` +
    `<polygon points="61,13 74,20 61,27" fill="#ffffff"/>` +
    `<circle cx="108" cy="20" r="14" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="1.4"/>` +
    `<polygon points="101,13 110,20 101,27" fill="#303133"/>` +
    path('M 112 13 V 27', 'none', 'textColor', 1.8)
}

/** 刷新按钮：逆时针圆弧 + 箭头，导数据、拉实时值都用它。 */
function refreshButton() {
  const width = 100
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'background', 6, 'borderColor', 1) +
    // 圆弧留 60° 缺口，箭头落在缺口起点：单笔画勾的箭头在 16px 高时会缩成一小段，用两块拼实心箭头。
    path('M 28 12 A 6.5 6.5 0 1 0 34 17.5', 'none', 'accentColor', 1.8) +
    path('M 24.6 8.4 L 31.6 8.4 L 28.1 14.2 Z', 'accentColor') +
    label(70, 21, `{{label}}`, 'textColor', 11)
}

/** 三态切换按钮：三格等宽，当前格实心并带底部指示条，用于自动/手动/检修。 */
function threeStateButton() {
  const width = 216
  const height = 40
  // 三段严格等分内框（2…214）：用 212/3 而不是手写 70，否则最后一段会短一截。
  const cellWidth = (width - 4) / 3
  const cells = [0, 1, 2].map((index) => [round2(2 + index * cellWidth), round2(cellWidth)])
  const titles = ['seg1', 'seg2', 'seg3']
  return rect(1, 1, width - 2, height - 2, 'background', 6, 'borderColor', 1) +
    cells.map(([x, w], index) => {
      const n = index + 1
      const active = `active === ${n}`
      return `<rect v-if="${active}" x="${x}" y="1" width="${w}" height="${height - 2}" rx="5" ${paint('fill', 'accentColor')}/>` +
        label(x + w / 2, 24, `{{${titles[index]}}}`, `${active} ? '#ffffff' : textColor`, 11) +
        // 底部指示条只在当前格出现：与实心块同一条 v-if，避免两处判断走岔。
        // y 取 31（实心块底边是 38），留 4px 余量，指示条不会贴在边框上。
        `<rect v-if="${active}" x="${x + 14}" y="31" width="${w - 28}" height="3" rx="1.5" ${paint('fill', '#ffffff')}/>`
    }).join('') +
    line(round2(2 + cellWidth), 8, round2(2 + cellWidth), 32, 'borderColor', 1) +
    line(round2(2 + cellWidth * 2), 8, round2(2 + cellWidth * 2), 32, 'borderColor', 1)
}

/** 虚线新增按钮：虚线框 + 加号，用于「添加分组 / 新建节点」这类空位入口。 */
function dashedAddButton() {
  const width = 168
  const height = 44
  return dashedRect(1, 1, width - 2, height - 2) +
    path('M 30 17 V 27 M 25 22 H 35', 'none', 'accentColor', 2) +
    label(104, 27, `{{label}}`, 'textColor', 12)
}

/** 保持按钮：按下后锁存，右侧小锁开口/合上表示是否已锁定。 */
function latchButton() {
  const width = 124
  const height = 44
  return plate(1, 1, width - 2, height - 2, "locked ? accentColor : background", "locked ? accentColor : borderColor") +
    label(56, 27, `{{label}}`, "locked ? '#ffffff' : textColor", 11) +
    // 锁体常驻，只有锁梁在锁定态才闭合：锁体形态不随状态跳动。
    rect(96, 21, 16, 12, "locked ? '#ffffff' : 'none'", 2, "locked ? '#ffffff' : mutedColor", 1.2) +
    `<path v-if="locked" d="M 99 21 V 17 A 5 5 0 0 1 109 17 V 21" ${paint('fill', 'none')} ${paint('stroke', '#ffffff')} stroke-width="1.4"/>` +
    `<path v-if="!locked" d="M 99 21 V 17 A 5 5 0 0 1 109 17" ${paint('fill', 'none')} ${paint('stroke', 'mutedColor')} stroke-width="1.4"/>`
}

/** 命令按钮：左侧色条标动作类别，右侧箭头提示会跳到下一屏。 */
function commandButton() {
  const width = 168
  const height = 40
  return rect(1, 1, width - 2, height - 2, 'background', 6, 'borderColor', 1) +
    rect(1, 1, 6, height - 2, "accentColor", 3) +
    label(60, 24, `{{label}}`, 'textColor', 12) +
    path('M 138 20 H 152 M 147 15 L 152 20 L 147 25', 'none', 'accentColor', 1.8)
}

/** 双联切换按钮：就地 / 远程两枚互斥，当前那枚实心。 */
function togglePairButton() {
  const width = 164
  const height = 36
  const cells = [[3, 76], [85, 76]]
  const titles = ['localText', 'remoteText']
  return cells.map(([x, w], index) => {
    const local = index === 0
    const active = local ? '!remote' : 'remote'
    return rect(x, 3, w, height - 6, `${active} ? accentColor : background`, 5,
      `${active} ? accentColor : borderColor`, 1) +
      label(x + w / 2, 23, `{{${titles[index]}}}`, `${active} ? '#ffffff' : textColor`, 11)
  }).join('')
}

/** 打印按钮：打印机图标 + 文字，报表与台账导出前的一步。 */
function printButton() {
  const width = 104
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'none', 6, 'borderColor', 1) +
    // 打印机：上出纸口 + 机身 + 下方纸张
    path('M 21 12 H 31 V 16 H 21 Z', 'none', 'textColor', 1.4) +
    rect(18, 16, 16, 9, 'none', 2, 'textColor', 1.4) +
    rect(21, 22, 10, 4, 'none', 1, 'textColor', 1.2) +
    label(72, 21, `{{label}}`, 'textColor', 11)
}

/** 导出按钮：下箭头落进托盘，与工具条里的下载图标同一套几何。 */
function exportButton() {
  const width = 104
  const height = 32
  return rect(1, 1, width - 2, height - 2, 'none', 6, 'borderColor', 1) +
    path('M 26 10 V 19 M 21 15 L 26 20 L 31 15 M 19 23 H 33', 'none', 'accentColor', 1.6) +
    label(72, 21, `{{label}}`, 'textColor', 11)
}

/** 全屏按钮：四个角括号，图纸与视频画面右上角常驻。 */
function fullscreenButton() {
  const size = 40
  // 四角括号是白色：底板是强调色实心，深色描边会糊在蓝底上。
  return plate(1, 1, size - 2, size - 2) +
    path('M 12 17 V 12 H 17 M 23 12 H 28 V 17 M 28 23 V 28 H 23 M 17 28 H 12 V 23', 'none', '#ffffff', 1.8)
}

/** 报警确认按钮：铃铛 + 文字 + 未确认计数，用于报警横幅右侧。 */
function ackButton() {
  const width = 152
  const height = 40
  return plate(1, 1, width - 2, height - 2) +
    // 铃铛：上窄下宽的钟体（顶弧收口）+ 底沿 + 铃舌。
    // 只画半圆 + 横线会读成「碗」或「伞」，钟体两侧必须向外张开。
    path('M 25 16 A 4 4 0 0 1 33 16 L 36 24 H 22 Z', 'none', 'warnColor', 1.6) +
    line(19, 24, 39, 24, 'warnColor', 1.6) +
    dot(29, 27.6, 'warnColor', 1.8) +
    label(72, 25, `{{label}}`, '#ffffff', 11) +
    `<circle cx="132" cy="20" r="10" ${paint('fill', 'stopColor')}/>` +
    label(132, 24, `{{countText}}`, '#ffffff', 9)
}

/** 递交按钮：右侧对勾，点下后换成「已提交」文案与成功色。 */
function submitButton() {
  const width = 132
  const height = 40
  return plate(1, 1, width - 2, height - 2, "submitted ? okColor : accentColor") +
    label(58, 25, `{{submitted ? doneText : label}}`, '#ffffff', 11) +
    path('M 104 20 l 4 4 l 7 -8', 'none', '#ffffff', 2)
}

const iconStackProperties = [...common, text('label', '按钮文字', '新增')]
const spinProperties = [...common, text('value', '当前值', '45.0')]
const mediaProperties = [...common]
const refreshProperties = [...common, text('label', '按钮文字', '刷新')]
const threeStateProperties = [
  ...common,
  text('seg1', '第一段', '自动'),
  text('seg2', '第二段', '手动'),
  text('seg3', '第三段', '检修'),
  number('active', '当前段序号', 1)
]
const dashedAddProperties = [...common, text('label', '按钮文字', '添加分组')]
const latchProperties = [...common, boolean('locked', '是否锁定', true), text('label', '按钮文字', '保持输出')]
const commandProperties = [...common, text('label', '按钮文字', '进入参数设置')]
const togglePairProperties = [...common, boolean('remote', '远程状态', true), text('localText', '就地文字', '就地'), text('remoteText', '远程文字', '远程')]
const printProperties = [...common, text('label', '按钮文字', '打印报表')]
const exportProperties = [...common, text('label', '按钮文字', '导出数据')]
const fullscreenProperties = [...common]
const ackProperties = [...common, text('label', '按钮文字', '确认报警'), text('countText', '未确认数', '3'), color('warnColor', '铃铛颜色', '#e6a23c'), color('stopColor', '计数底色', '#e74c3c')]
const submitProperties = [...common, boolean('submitted', '未绑定时已提交', false), text('modelStateKey', '已提交状态绑定（画面状态键）', ''), text('label', '按钮文字', '提交'), text('doneText', '完成文字', '已提交'), color('okColor', '完成颜色', '#18a058')]

const powerProperties = [
  ...common,
  boolean('on', '是否运行', true),
  text('onText', '运行文字', '启动'),
  text('offText', '停止文字', '停止'),
  color('okColor', '运行颜色', '#18a058')
]
const startStopProperties = [
  ...common,
  boolean('running', '运行状态', true),
  text('startText', '上方文字', '启动'),
  text('stopText', '下方文字', '停止'),
  color('okColor', '启动颜色', '#18a058'),
  color('stopColor', '停止颜色', '#e74c3c')
]
const illuminatedProperties = [
  ...common,
  boolean('lit', '指示灯亮', true),
  text('label', '按钮文字', '合闸'),
  color('lightColor', '灯色', '#2fd07a')
]
const twoLineProperties = [...common, text('label', '主文字', '下发参数'), text('hint', '副文字', '写入当前设定')]
const pillProperties = [...common, text('label', '按钮文字', '确定')]
const flatProperties = [...common, text('label', '按钮文字', '更多')]
const outlineProperties = [...common, text('label', '按钮文字', '详情')]
const splitProperties = [...common, text('label', '按钮文字', '批量操作')]
const actionTileProperties = [...common, text('label', '标题', '设备台账'), text('hint', '副标题', '32 台在线')]
const confirmProperties = [
  ...common,
  boolean('confirming', '等待确认', false),
  text('label', '按钮文字', '删除记录'),
  text('confirmText', '确认文字', '确认'),
  text('cancelText', '取消文字', '取消'),
  color('stopColor', '危险色', '#e74c3c')
]
const disabledProperties = [...common, text('label', '按钮文字', '不可用')]
const iconClusterProperties = [...common, color('stopColor', '危险图标颜色', '#e74c3c')]
const holdProperties = [...common, number('percent', '长按进度', 0), text('label', '按钮文字', '长按下发'), color('okColor', '进度颜色', '#2fd07a')]
const backProperties = [...common, text('label', '按钮文字', '返回')]
const closeProperties = [...common]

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
  badge: 'button-badge',
  power: 'button-power',
  startStop: 'button-start-stop',
  illuminated: 'button-illuminated',
  twoLine: 'button-two-line',
  pill: 'button-pill',
  flat: 'button-flat',
  outline: 'button-outline',
  split: 'button-split',
  actionTile: 'button-action-tile',
  confirm: 'button-confirm',
  disabled: 'button-disabled',
  iconCluster: 'button-icon-cluster',
  hold: 'button-hold',
  back: 'button-back',
  close: 'button-close',
  iconStack: 'button-icon-stack',
  spin: 'button-spin',
  media: 'button-media',
  refresh: 'button-refresh',
  threeState: 'button-three-state',
  dashedAdd: 'button-dashed-add',
  latch: 'button-latch',
  command: 'button-command',
  togglePair: 'button-toggle-pair',
  print: 'button-print',
  export: 'button-export',
  fullscreen: 'button-fullscreen',
  ack: 'button-ack',
  submit: 'button-submit'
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
    button(BUTTON_WIDGET_CODES.badge, '计数按钮', 128, 36, badgeButton(), badgeProperties),
    button(BUTTON_WIDGET_CODES.power, '电源按钮', 84, 92, powerButton(), powerProperties),
    button(BUTTON_WIDGET_CODES.startStop, '启停按钮', 132, 84, startStopButton(), startStopProperties),
    button(BUTTON_WIDGET_CODES.illuminated, '带灯按钮', 156, 48, illuminatedButton(), illuminatedProperties),
    button(BUTTON_WIDGET_CODES.twoLine, '双行按钮', 140, 52, twoLineButton(), twoLineProperties),
    button(BUTTON_WIDGET_CODES.pill, '胶囊按钮', 128, 36, pillButton(), pillProperties),
    button(BUTTON_WIDGET_CODES.flat, '文字按钮', 96, 32, flatButton(), flatProperties),
    button(BUTTON_WIDGET_CODES.outline, '描边按钮', 104, 32, outlineButton(), outlineProperties),
    button(BUTTON_WIDGET_CODES.split, '分体按钮', 148, 34, splitButton(), splitProperties),
    button(BUTTON_WIDGET_CODES.actionTile, '操作卡片按钮', 168, 84, actionTileButton(), actionTileProperties),
    button(BUTTON_WIDGET_CODES.confirm, '二次确认按钮', 188, 40, confirmButton(), confirmProperties),
    button(BUTTON_WIDGET_CODES.disabled, '禁用按钮', 104, 32, disabledButton(), disabledProperties),
    button(BUTTON_WIDGET_CODES.iconCluster, '图标按钮组', 184, 44, iconClusterButton(), iconClusterProperties),
    button(BUTTON_WIDGET_CODES.hold, '长按确认按钮', 136, 38, holdButton(), holdProperties),
    button(BUTTON_WIDGET_CODES.back, '返回按钮', 104, 32, backButton(), backProperties),
    button(BUTTON_WIDGET_CODES.close, '关闭按钮', 34, 34, closeButton(), closeProperties),
    button(BUTTON_WIDGET_CODES.iconStack, '图标堆叠按钮', 76, 66, iconStackButton(), iconStackProperties),
    button(BUTTON_WIDGET_CODES.spin, '上下步进按钮', 44, 72, spinButton(), spinProperties),
    button(BUTTON_WIDGET_CODES.media, '播放控制组', 132, 40, mediaButton(), mediaProperties),
    button(BUTTON_WIDGET_CODES.refresh, '刷新按钮', 100, 32, refreshButton(), refreshProperties),
    button(BUTTON_WIDGET_CODES.threeState, '三态切换按钮', 216, 40, threeStateButton(), threeStateProperties),
    button(BUTTON_WIDGET_CODES.dashedAdd, '虚线新增按钮', 168, 44, dashedAddButton(), dashedAddProperties),
    button(BUTTON_WIDGET_CODES.latch, '保持按钮', 124, 44, latchButton(), latchProperties),
    button(BUTTON_WIDGET_CODES.command, '命令按钮', 168, 40, commandButton(), commandProperties),
    button(BUTTON_WIDGET_CODES.togglePair, '双联切换按钮', 164, 36, togglePairButton(), togglePairProperties),
    button(BUTTON_WIDGET_CODES.print, '打印按钮', 104, 32, printButton(), printProperties),
    button(BUTTON_WIDGET_CODES.export, '导出按钮', 104, 32, exportButton(), exportProperties),
    button(BUTTON_WIDGET_CODES.fullscreen, '全屏按钮', 40, 40, fullscreenButton(), fullscreenProperties),
    button(BUTTON_WIDGET_CODES.ack, '报警确认按钮', 152, 40, ackButton(), ackProperties),
    button(BUTTON_WIDGET_CODES.submit, '递交按钮', 132, 40, submitButton(), submitProperties)
  ]
}
