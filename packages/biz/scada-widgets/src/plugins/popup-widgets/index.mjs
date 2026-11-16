import {
  arcPath,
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

// 弹窗层图元族：确认框、提示框、表单弹窗、输入弹窗、步骤弹窗、左右抽屉、
// 气泡确认、轻提示、通知卡、气泡提示、右键菜单、全屏遮罩与浮动小窗。
// 全部是纯模板几何：显隐由节点可见性/事件绑定控制，模板不写整块 v-if 隐藏，
// 表单校验、提交、请求与弹层关闭动画都交给画布 eventBindings 或宿主组件。
// 遮罩的「半透明」用浅灰实色代替——模板属性白名单里没有 fill-opacity。

/** 投影：往右下错 2–3px 的浅灰底块，替代模板不支持的 filter/box-shadow。 */
const shadow = (x, y, width, height, radius) => rect(x + 2, y + 3, width, height, '#e9edf3', radius)

/** 右上角关闭叉：两条对角线，位置由调用方给，方便左右抽屉镜像。 */
const closeIcon = (x, y, size = 10, stroke = 'mutedColor') =>
  path(`M ${x} ${y} l ${size} ${size} M ${x + size} ${y} l -${size} ${size}`, 'none', stroke, 1.5)

/** 确认弹窗：320×200，警示圆标 + 两行正文 + 取消/确定。 */
function confirmDialog() {
  const width = 320
  const height = 200
  return shadow(1, 1, width - 2, height - 2, 10) +
    rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    rect(1, 1, width - 2, 42, '#f8fafc', 9) +
    label(width / 2, 27, `{{title}}`, 'textColor', 14) +
    closeIcon(286, 16, 10) +
    `<circle cx="160" cy="82" r="15" ${paint('fill', 'levelColor')}/>` +
    label(160, 88, '!', '#ffffff', 16) +
    label(160, 124, `{{message}}`, 'textColor', 12) +
    label(160, 146, `{{hint}}`, 'mutedColor', 10) +
    rect(140, 158, 64, 26, 'none', 5, 'borderColor', 1) +
    label(172, 175, `{{cancelText}}`, 'textColor', 10) +
    rect(212, 158, 72, 26, 'accentColor', 5) +
    label(248, 175, `{{confirmText}}`, '#ffffff', 10)
}

/** 提示弹窗：300×186，圆环 + 对勾 + 单按钮，适合「操作成功」这类结果反馈。 */
function alertDialog() {
  const width = 300
  const height = 186
  return shadow(1, 1, width - 2, height - 2, 10) +
    rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    `<circle cx="150" cy="56" r="20" fill="none" ${paint('stroke', 'levelColor')} stroke-width="3"/>` +
    path('M 141 57 l 6 6 l 12 -14', 'none', 'levelColor', 3) +
    label(150, 100, `{{title}}`, 'textColor', 13) +
    label(150, 124, `{{message}}`, 'mutedColor', 10) +
    rect(114, 146, 72, 26, 'accentColor', 5) +
    label(150, 163, `{{confirmText}}`, '#ffffff', 10)
}

/** 表单弹窗：380×300，四行「字段名 + 输入框 + 值」+ 底部重置/保存。 */
function formDialog() {
  const width = 380
  const height = 300
  const valueX = 235
  const rows = [62, 100, 138, 176]
  return shadow(1, 1, width - 2, height - 2, 10) +
    rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    rect(1, 1, width - 2, 42, '#f8fafc', 9) +
    label(width / 2, 27, `{{title}}`, 'textColor', 14) +
    closeIcon(346, 16, 10) +
    rows.map((y, index) => {
      const n = index + 1
      return label(64, y + 17, `{{label${n}}}`, 'mutedColor', 10) +
        rect(110, y, 250, 26, '#fbfcfe', 4, 'borderColor', 1) +
        label(valueX, y + 17, `{{value${n}}}`, 'textColor', 11)
    }).join('') +
    label(width / 2, 222, `{{hint}}`, 'mutedColor', 10) +
    line(1, 244, width - 1, 244, 'borderColor', 1) +
    rect(240, 258, 60, 26, 'none', 5, 'borderColor', 1) +
    label(270, 275, `{{resetText}}`, 'textColor', 10) +
    rect(310, 258, 56, 26, 'accentColor', 5) +
    label(338, 275, `{{submitText}}`, '#ffffff', 10)
}

/** 输入弹窗：340×220，正文 + 多行输入区 + 字数统计 + 取消/提交。 */
function promptDialog() {
  const width = 340
  const height = 220
  return shadow(1, 1, width - 2, height - 2, 10) +
    rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    rect(1, 1, width - 2, 40, '#f8fafc', 9) +
    label(width / 2, 26, `{{title}}`, 'textColor', 13) +
    closeIcon(306, 15, 10) +
    label(170, 68, `{{message}}`, 'textColor', 11) +
    rect(24, 82, 292, 74, '#fbfcfe', 6, 'borderColor', 1) +
    label(170, 112, `{{line1}}`, 'textColor', 11) +
    label(170, 136, `{{line2}}`, 'textColor', 11) +
    label(300, 152, `{{countText}}`, 'mutedColor', 9) +
    rect(168, 176, 70, 26, 'none', 5, 'borderColor', 1) +
    label(203, 193, `{{cancelText}}`, 'textColor', 10) +
    rect(248, 176, 72, 26, 'accentColor', 5) +
    label(284, 193, `{{confirmText}}`, '#ffffff', 10)
}

/** 步骤弹窗：380×310，三枚步骤圆点 + 内容块 + 上一步/下一步。 */
function stepDialog() {
  const width = 380
  const height = 310
  const stops = [80, 190, 300]
  const steps = stops.map((cx, index) => {
    const n = index + 1
    // 已完成的步骤用强调色实底，当前步与后续步用描边：一眼看出进度。
    return `<circle v-if="current >= ${n}" cx="${cx}" cy="62" r="11" ${paint('fill', 'accentColor')}/>` +
      `<circle v-else cx="${cx}" cy="62" r="11" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="2"/>` +
      label(cx, 67, `${n}`, `current >= ${n} ? '#ffffff' : mutedColor`, 11)
  }).join('')
  return shadow(1, 1, width - 2, height - 2, 10) +
    rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    rect(1, 1, width - 2, 38, '#f8fafc', 9) +
    label(width / 2, 25, `{{title}}`, 'textColor', 13) +
    line(96, 62, 174, 62, 'borderColor', 2) +
    line(206, 62, 284, 62, 'borderColor', 2) +
    steps +
    label(80, 92, `{{step1}}`, 'textColor', 9) +
    label(190, 92, `{{step2}}`, 'textColor', 9) +
    label(300, 92, `{{step3}}`, 'textColor', 9) +
    rect(24, 110, 332, 80, '#fbfcfe', 6, 'borderColor', 1) +
    label(190, 142, `{{line1}}`, 'textColor', 11) +
    label(190, 170, `{{line2}}`, 'textColor', 11) +
    label(190, 218, `{{hint}}`, 'mutedColor', 10) +
    line(1, 244, width - 1, 244, 'borderColor', 1) +
    rect(196, 262, 64, 26, 'none', 5, 'borderColor', 1) +
    label(228, 279, `{{prevText}}`, 'textColor', 10) +
    rect(272, 262, 84, 26, 'accentColor', 5) +
    label(314, 279, `{{nextText}}`, '#ffffff', 10)
}

/** 右侧抽屉：360×400，页头 + 三张详情卡 + 页脚按钮，贴右边缘直角。 */
function drawer() {
  const width = 360
  const height = 400
  const rows = [96, 156, 216]
  return rect(0, 0, width - 4, height, 'background', 0, 'borderColor', 1) +
    rect(0, 0, width - 4, 50, '#f8fafc') +
    label(178, 31, `{{title}}`, 'textColor', 14) +
    closeIcon(322, 20, 10) +
    label(178, 70, `{{subtitle}}`, 'mutedColor', 10) +
    rows.map((y, index) => {
      const n = index + 1
      return rect(16, y, 324, 52, '#fbfcfe', 6, 'borderColor', 1) +
        label(178, y + 22, `{{name${n}}}`, 'textColor', 11) +
        label(178, y + 40, `{{value${n}}}`, 'mutedColor', 9)
    }).join('') +
    label(178, 304, `{{hint}}`, 'mutedColor', 10) +
    line(0, 336, width - 4, 336, 'borderColor', 1) +
    rect(190, 352, 74, 26, 'none', 5, 'borderColor', 1) +
    label(227, 369, `{{cancelText}}`, 'textColor', 10) +
    rect(272, 352, 74, 26, 'accentColor', 5) +
    label(309, 369, `{{confirmText}}`, '#ffffff', 10)
}

/** 左侧抽屉：320×400，页头 + 五条导航项（当前项高亮）+ 底部主按钮。 */
function leftDrawer() {
  const width = 320
  const height = 400
  const items = [64, 104, 144, 184, 224]
  return rect(0, 0, width - 4, height, 'background', 0, 'borderColor', 1) +
    rect(0, 0, width - 4, 50, '#f8fafc') +
    closeIcon(20, 20, 10) +
    label(170, 31, `{{title}}`, 'textColor', 14) +
    items.map((y, index) => {
      const n = index + 1
      return `<rect v-if="active === ${n}" x="10" y="${y}" width="${width - 20}" height="36" rx="6" ${paint('fill', '#eef4ff')}/>` +
        `<circle cx="30" cy="${y + 18}" r="4" ${paint('fill', `active === ${n} ? markerColor : mutedColor`)}/>` +
        label(170, y + 23, `{{item${n}}}`, `active === ${n} ? accentColor : textColor`, 10)
    }).join('') +
    label(170, 300, `{{hint}}`, 'mutedColor', 10) +
    line(0, 342, width - 4, 342, 'borderColor', 1) +
    rect(24, 356, 272, 30, 'accentColor', 6) +
    label(160, 375, `{{footerText}}`, '#ffffff', 11)
}

/** 气泡确认：236×126，正文 + 取消/确定 + 下方小三角指向触发点。 */
function popconfirm() {
  const width = 236
  const height = 126
  return shadow(1, 1, width - 2, 104, 8) +
    rect(1, 1, width - 2, 104, 'background', 8, 'borderColor', 1) +
    `<polygon points="106,104 130,104 118,118" ${paint('fill', 'background')} ${paint('stroke', 'borderColor')} stroke-width="1"/>` +
    label(118, 32, `{{title}}`, 'textColor', 12) +
    label(118, 56, `{{message}}`, 'mutedColor', 10) +
    rect(86, 68, 64, 24, 'none', 5, 'borderColor', 1) +
    label(118, 84, `{{cancelText}}`, 'textColor', 10) +
    rect(156, 68, 64, 24, 'accentColor', 5) +
    label(188, 84, `{{confirmText}}`, '#ffffff', 10)
}

/** 轻提示：260×44，深色胶囊 + 状态圆 + 白字，顶部居中弹出用。 */
function toast() {
  const width = 260
  const height = 44
  return rect(1, 1, width - 2, height - 2, '#303133', 21) +
    `<circle cx="28" cy="22" r="9" ${paint('fill', 'levelColor')}/>` +
    path('M 24 22 l 3 3 l 6 -7', 'none', '#ffffff', 1.8) +
    label(146, 27, `{{text}}`, '#ffffff', 12)
}

/** 通知卡片：320×104，左侧级别色条 + 图标 + 标题/正文/时间/两个操作。 */
function notification() {
  const width = 320
  const height = 104
  return shadow(1, 1, width - 2, height - 2, 8) +
    rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    rect(1, 1, 5, height - 2, 'levelColor', 2) +
    `<circle cx="34" cy="32" r="13" ${paint('fill', 'levelColor')}/>` +
    label(34, 37, '!', '#ffffff', 13) +
    label(170, 26, `{{title}}`, 'textColor', 12) +
    label(170, 50, `{{message}}`, 'mutedColor', 10) +
    label(96, 80, `{{time}}`, 'mutedColor', 9) +
    label(252, 80, `{{action1}}`, 'accentColor', 10) +
    label(296, 80, `{{action2}}`, 'mutedColor', 10)
}

/** 气泡提示：168×60，深色圆角块 + 单行白字 + 下方小三角。 */
function tooltip() {
  const width = 168
  const height = 60
  return rect(1, 1, width - 2, 40, '#303133', 6) +
    label(width / 2, 26, `{{text}}`, '#ffffff', 11) +
    `<polygon points="74,41 94,41 84,54" ${paint('fill', '#303133')}/>`
}

/** 右键菜单：180×176，五条命令 + 右侧快捷键，当前项高亮。 */
function contextMenu() {
  const width = 180
  const height = 176
  const rows = [8, 40, 72, 104, 136]
  return shadow(1, 1, width - 2, height - 2, 8) +
    rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    rows.map((y, index) => {
      const n = index + 1
      return `<rect v-if="active === ${n}" x="6" y="${y}" width="${width - 12}" height="30" rx="5" ${paint('fill', '#eef4ff')}/>` +
        label(80, y + 20, `{{item${n}}}`, `active === ${n} ? accentColor : textColor`, 10) +
        label(152, y + 20, `{{key${n}}}`, 'mutedColor', 9)
    }).join('')
}

/** 全屏遮罩：400×240，底下的页面骨架 + 半透明深色遮罩 + 居中加载卡。
 *  遮罩用 rgba 实色（模板属性白名单没有 fill-opacity，但 rgba 是合法颜色值），
 *  这样底层骨架能透出来，看起来才是「盖住而不是替换」。 */
function maskOverlay() {
  const width = 400
  const height = 240
  return rect(0, 0, width, height, '#eef1f6') +
    rect(0, 0, width, 34, 'background') +
    rect(16, 13, 64, 8, '#dfe4ec', 3) +
    rect(300, 12, 84, 10, '#e4e9f1', 4) +
    rect(16, 52, 108, 74, 'background', 8, '#e4e9f1', 1) +
    rect(28, 66, 60, 8, '#dfe4ec', 3) +
    rect(28, 82, 84, 6, '#e9edf3', 3) +
    rect(28, 96, 68, 6, '#e9edf3', 3) +
    rect(140, 52, 108, 74, 'background', 8, '#e4e9f1', 1) +
    rect(152, 66, 52, 8, '#dfe4ec', 3) +
    rect(152, 82, 84, 6, '#e9edf3', 3) +
    rect(152, 96, 62, 6, '#e9edf3', 3) +
    rect(264, 52, 120, 74, 'background', 8, '#e4e9f1', 1) +
    rect(276, 66, 48, 8, '#dfe4ec', 3) +
    rect(276, 82, 96, 6, '#e9edf3', 3) +
    rect(276, 96, 74, 6, '#e9edf3', 3) +
    rect(16, 142, 368, 82, 'background', 8, '#e4e9f1', 1) +
    rect(28, 156, 72, 8, '#dfe4ec', 3) +
    rect(28, 172, 320, 6, '#e9edf3', 3) +
    rect(28, 186, 288, 6, '#e9edf3', 3) +
    rect(28, 200, 300, 6, '#e9edf3', 3) +
    rect(0, 0, width, height, 'rgba(15,23,42,0.42)') +
    rect(96, 76, 208, 96, 'background', 10) +
    `<circle cx="200" cy="108" r="15" fill="none" ${paint('stroke', '#e4e9f1')} stroke-width="3"/>` +
    // 加载圈画 300°：从 -60° 顺时针到 240°，缺口留在右下，一眼是「在转」而不是「指针」。
    path(arcPath(200, 108, 15, -60, 240), 'none', 'accentColor', 3) +
    label(200, 142, `{{text}}`, 'textColor', 12) +
    label(200, 160, `{{hint}}`, 'mutedColor', 9)
}

/** 浮动小窗：300×190，标题栏 + 两行反馈 + 进度条 + 状态与主按钮。 */
function floatWindow() {
  const width = 300
  const height = 190
  const travel = '252 * Max(0, Min(100, percent)) / 100'
  return shadow(1, 1, width - 2, height - 2, 8) +
    rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    rect(1, 1, width - 2, 32, '#f5f7fa', 8) +
    label(150, 22, `{{title}}`, 'textColor', 11) +
    closeIcon(268, 12, 8) +
    label(150, 58, `{{line1}}`, 'textColor', 11) +
    label(150, 80, `{{line2}}`, 'mutedColor', 10) +
    rect(24, 98, 252, 10, '#eef0f3', 5) +
    `<rect x="24" y="98" height="10" rx="5" ${paint('fill', 'accentColor')} :width="${travel}"/>` +
    label(150, 132, `{{valueText}}`, 'textColor', 12) +
    `<circle cx="30" cy="161" r="6" ${paint('fill', 'levelColor')}/>` +
    label(78, 165, `{{statusText}}`, 'mutedColor', 10) +
    rect(196, 148, 80, 26, 'accentColor', 5) +
    label(236, 165, `{{confirmText}}`, '#ffffff', 10)
}

const confirmProperties = [
  ...common,
  text('title', '标题', '操作确认'),
  text('message', '正文', '确认要停止 1# 示例设备吗？'),
  text('hint', '辅助说明', '停止后需人工确认才能重新启动'),
  text('cancelText', '取消按钮', '取消'),
  text('confirmText', '确认按钮', '确定'),
  color('levelColor', '提示色', '#e6a23c')
]
const alertProperties = [
  ...common,
  text('title', '标题', '提交成功'),
  text('message', '正文', '参数已写入示例设备'),
  text('confirmText', '按钮文字', '知道了'),
  color('levelColor', '结果颜色', '#18a058')
]
const formProperties = [
  ...common,
  text('title', '标题', '参数设定'),
  text('label1', '字段一', '设定值'),
  text('label2', '字段二', '上限'),
  text('label3', '字段三', '下限'),
  text('label4', '字段四', '单位'),
  text('value1', '值一', '0.72'),
  text('value2', '值二', '0.90'),
  text('value3', '值三', '0.45'),
  text('value4', '值四', 'MPa'),
  text('hint', '底部提示', '修改后需点击保存生效'),
  text('resetText', '重置按钮', '重置'),
  text('submitText', '保存按钮', '保存')
]
const promptProperties = [
  ...common,
  text('title', '标题', '填写操作原因'),
  text('message', '正文', '请填写本次操作的原因'),
  text('line1', '输入行一', '示例：夜间检修'),
  text('line2', '输入行二', '预计 30 分钟完成'),
  text('countText', '字数统计', '18/200'),
  text('cancelText', '取消按钮', '取消'),
  text('confirmText', '提交按钮', '提交')
]
const stepProperties = [
  ...common,
  text('title', '标题', '启动向导'),
  text('step1', '步骤一', '条件检查'),
  text('step2', '步骤二', '参数确认'),
  text('step3', '步骤三', '下发执行'),
  number('current', '当前步骤', 2),
  text('line1', '内容行一', '冷却水温 32 ℃，允许启动'),
  text('line2', '内容行二', '出口阀位 100%，联锁已解除'),
  text('hint', '进度说明', '第 2 步，共 3 步'),
  text('prevText', '上一步按钮', '上一步'),
  text('nextText', '下一步按钮', '下一步')
]
const drawerProperties = [
  ...common,
  text('title', '标题', '设备详情'),
  text('subtitle', '副标题', '示例 1# 泵 · 运行中'),
  text('name1', '名称一', '型号'),
  text('name2', '名称二', '额定功率'),
  text('name3', '名称三', '累计运行'),
  text('value1', '值一', 'ISG100-160'),
  text('value2', '值二', '15 kW'),
  text('value3', '值三', '1286 h'),
  text('hint', '底部说明', '最近更新 10:08'),
  text('cancelText', '次按钮', '关闭'),
  text('confirmText', '主按钮', '更多操作')
]
const leftDrawerProperties = [
  ...common,
  text('title', '标题', '功能导航'),
  text('item1', '菜单一', '设备总览'),
  text('item2', '菜单二', '参数设定'),
  text('item3', '菜单三', '趋势查询'),
  text('item4', '菜单四', '报警记录'),
  text('item5', '菜单五', '报表导出'),
  number('active', '当前项', 1),
  text('hint', '底部说明', 'Ctrl+K 快速检索'),
  text('footerText', '底部按钮', '进入工作台'),
  color('markerColor', '当前项圆点', '#2f7cf6')
]
const popconfirmProperties = [
  ...common,
  text('title', '标题', '确认停泵？'),
  text('message', '正文', '该操作将停止示例 1# 泵'),
  text('cancelText', '取消按钮', '取消'),
  text('confirmText', '确认按钮', '确定')
]
const toastProperties = [
  ...common,
  text('text', '提示文字', '参数已保存'),
  color('levelColor', '状态颜色', '#18a058')
]
const notificationProperties = [
  ...common,
  text('title', '标题', '补水阀已关闭'),
  text('message', '正文', '液位到 82%，联锁关闭补水阀'),
  text('time', '时间', '10:05'),
  text('action1', '操作一', '查看'),
  text('action2', '操作二', '忽略'),
  color('levelColor', '级别颜色', '#e6a23c')
]
const tooltipProperties = [...common, text('text', '提示文字', '点击查看历史趋势')]
const contextMenuProperties = [
  ...common,
  text('item1', '命令一', '复制'),
  text('item2', '命令二', '粘贴'),
  text('item3', '命令三', '导出 SVG'),
  text('item4', '命令四', '锁定图元'),
  text('item5', '命令五', '删除'),
  text('key1', '快捷键一', 'Ctrl+C'),
  text('key2', '快捷键二', 'Ctrl+V'),
  text('key3', '快捷键三', 'Ctrl+E'),
  text('key4', '快捷键四', 'Ctrl+L'),
  text('key5', '快捷键五', 'Del'),
  number('active', '高亮项', 3)
]
const maskProperties = [
  ...common,
  text('text', '加载文字', '正在加载画面…'),
  text('hint', '辅助文字', '数据同步中，请稍候')
]
const floatProperties = [
  ...common,
  text('title', '标题', '快捷设定'),
  text('line1', '第一行', '目标频率 42.0 Hz'),
  text('line2', '第二行', '当前反馈 41.8 Hz'),
  text('valueText', '读数', '98%'),
  text('statusText', '状态文字', '运行中'),
  text('confirmText', '按钮文字', '应用'),
  number('percent', '进度百分比', 68),
  color('levelColor', '状态颜色', '#18a058')
]

const popup = (id, name, width, height, source, properties) =>
  createSymbol({ category: '弹窗', id, name, width, height, source, properties })

export const POPUP_WIDGET_CODES = {
  confirm: 'popup-confirm',
  alert: 'popup-alert',
  form: 'popup-form',
  prompt: 'popup-prompt',
  step: 'popup-step',
  drawer: 'popup-drawer',
  leftDrawer: 'popup-drawer-left',
  popconfirm: 'popup-popconfirm',
  toast: 'popup-toast',
  notification: 'popup-notification',
  tooltip: 'popup-tooltip',
  contextMenu: 'popup-context-menu',
  mask: 'popup-mask',
  floatWindow: 'popup-float'
}

export const POPUP_WIDGETS_PLUGIN = {
  id: 'popup-widgets',
  symbols: [
    popup(POPUP_WIDGET_CODES.confirm, '确认弹窗', 320, 200, confirmDialog(), confirmProperties),
    popup(POPUP_WIDGET_CODES.alert, '提示弹窗', 300, 186, alertDialog(), alertProperties),
    popup(POPUP_WIDGET_CODES.form, '表单弹窗', 380, 300, formDialog(), formProperties),
    popup(POPUP_WIDGET_CODES.prompt, '输入弹窗', 340, 220, promptDialog(), promptProperties),
    popup(POPUP_WIDGET_CODES.step, '步骤弹窗', 380, 310, stepDialog(), stepProperties),
    popup(POPUP_WIDGET_CODES.drawer, '右侧抽屉', 360, 400, drawer(), drawerProperties),
    popup(POPUP_WIDGET_CODES.leftDrawer, '左侧抽屉', 320, 400, leftDrawer(), leftDrawerProperties),
    popup(POPUP_WIDGET_CODES.popconfirm, '气泡确认', 236, 126, popconfirm(), popconfirmProperties),
    popup(POPUP_WIDGET_CODES.toast, '轻提示', 260, 44, toast(), toastProperties),
    popup(POPUP_WIDGET_CODES.notification, '通知卡片', 320, 104, notification(), notificationProperties),
    popup(POPUP_WIDGET_CODES.tooltip, '气泡提示', 168, 60, tooltip(), tooltipProperties),
    popup(POPUP_WIDGET_CODES.contextMenu, '右键菜单', 180, 176, contextMenu(), contextMenuProperties),
    popup(POPUP_WIDGET_CODES.mask, '加载遮罩', 400, 240, maskOverlay(), maskProperties),
    popup(POPUP_WIDGET_CODES.floatWindow, '浮动小窗', 300, 190, floatWindow(), floatProperties)
  ]
}
