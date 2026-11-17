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

// 导航图元族：侧栏、顶栏、面包屑、树、步骤、页签、分页、底部栏、下拉、标题栏、
// 图标导轨、快捷宫格、折叠菜单与锚点索引。
// 全部是纯模板几何：当前项只由参数决定，跳转/展开/收起交给画布 eventBindings 或宿主路由。

/** 右向（或左向）折线箭头：面包屑、列表项与翻页按钮共用。 */
const chevron = (x, y, direction = 1, stroke = 'mutedColor', size = 4) =>
  path(`M ${x - size * direction} ${y - size} l ${size * direction} ${size} l ${-size * direction} ${size}`, 'none', stroke, 1.4)

/** 侧边导航：标题区 + 五个菜单项，当前项带浅蓝底与左侧强调条。 */
function sidebar() {
  const width = 200
  const height = 280
  const rows = [86, 122, 158, 194, 230]
  const items = ['item1', 'item2', 'item3', 'item4', 'item5']
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    rect(1, 1, width - 2, 46, '#f8fafc', 9) +
    label(width / 2, 29, `{{title}}`, 'textColor', 13) +
    rows.map((y, index) => {
      const n = index + 1
      const active = `active === ${n}`
      return `<rect v-if="${active}" x="10" y="${y - 15}" width="${width - 20}" height="28" rx="6" ${paint('fill', '#eef4ff')}/>` +
        `<rect v-if="${active}" x="10" y="${y - 15}" width="3" height="28" rx="1.5" ${paint('fill', 'accentColor')}/>` +
        // 左侧图标位：当前项实心圆点，其余为空心圆环，避免长文字与图标重叠。
        `<circle cx="30" cy="${y}" r="4" ${paint('fill', `${active} ? accentColor : 'none'`)} ${paint('stroke', `${active} ? accentColor : mutedColor`)} stroke-width="1.4"/>` +
        label(122, y + 4, `{{${items[index]}}}`, `${active} ? accentColor : textColor`, 11)
    }).join('') +
    line(1, 250, width - 1, 250) +
    label(width / 2, 268, `{{footText}}`, 'mutedColor', 9)
}

/** 顶部菜单：品牌块 + 四段菜单，当前段用底部短横线标记。 */
function topMenu() {
  const width = 420
  const height = 48
  const centers = [148, 224, 300, 376]
  const items = ['menu1', 'menu2', 'menu3', 'menu4']
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    rect(14, 11, 26, 26, 'accentColor', 7) +
    path('M 21 24 H 33 M 27 18 V 30', 'none', '#ffffff', 2) +
    label(74, 29, `{{title}}`, 'textColor', 13) +
    centers.map((x, index) => {
      const n = index + 1
      const active = `active === ${n}`
      return `<rect v-if="${active}" x="${x - 24}" y="38" width="48" height="3" rx="1.5" ${paint('fill', 'accentColor')}/>` +
        label(x, 28, `{{${items[index]}}}`, `${active} ? accentColor : textColor`, 11)
    }).join('')
}

/** 面包屑：根级 / 上级 / 当前页，右侧带条数与分隔线。 */
function breadcrumbNav() {
  const width = 380
  const height = 36
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    label(34, 22, `{{rootText}}`, 'mutedColor', 11) +
    chevron(58, 18) +
    label(102, 22, `{{parentText}}`, 'mutedColor', 11) +
    chevron(142, 18) +
    label(190, 22, `{{currentText}}`, 'textColor', 11) +
    line(300, 10, 300, 26) +
    label(340, 22, `{{countText}}`, 'mutedColor', 10)
}

/** 树形导航：两级设备树，当前节点带高亮底与缩进引导线。 */
function treeNav() {
  const width = 240
  const height = 220
  // 三行二级节点：行中心 y 与高亮底（中心上下各 12）共用同一组坐标。
  const rows = [88, 114, 174]
  const items = ['child1', 'child2', 'child3']
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(width / 2, 26, `{{title}}`, 'textColor', 13) +
    line(1, 42, width - 1, 42) +
    // 一级节点：展开态用下向箭头，收起态用右向箭头。
    path('M 22 52 l 4 4 l 4 -4', 'none', 'mutedColor', 1.4) +
    label(112, 60, `{{group1}}`, 'textColor', 11) +
    // 二级节点：缩进引导线；当前项换浅蓝底并把文字转成强调色。
    line(40, 68, 40, 126) +
    rows.map((y, index) => {
      const n = index + 1
      const active = `current === ${n}`
      return `<rect v-if="${active}" x="48" y="${y - 16}" width="184" height="24" rx="5" ${paint('fill', '#eef4ff')}/>` +
        label(126, y, `{{${items[index]}}}`, `${active} ? accentColor : textColor`, 10)
    }).join('') +
    path('M 22 138 l 4 4 l 4 -4', 'none', 'mutedColor', 1.4) +
    label(112, 146, `{{group2}}`, 'textColor', 11) +
    // 第二组只有一个子项：引导线只画到该行，避免悬空到分组三。
    line(40, 158, 40, 186) +
    path('M 26 194 l 4 4 l 4 -4', 'none', 'mutedColor', 1.4) +
    label(112, 202, `{{group3}}`, 'mutedColor', 11)
}

/** 步骤导航：四步圆点 + 连接线，已完成/当前/未开始三态。 */
function stepsNav() {
  const width = 420
  const height = 72
  const centers = [48, 156, 264, 372]
  const titles = ['step1', 'step2', 'step3', 'step4']
  return centers.map((cx, index) => {
    const n = index + 1
    const done = `current > ${n}`
    const now = `current === ${n}`
    const reached = `current >= ${n}`
    // 连接线按「左端点是否已到达」着色：当前步骤左侧的线是实线，右侧留灰。
    const linkDone = `current >= ${n - 1}`
    return (index === 0 ? '' : line(cx - 96, 28, cx - 12, 28, `${linkDone} ? accentColor : borderColor`, 2)) +
      `<circle cx="${cx}" cy="28" r="12" ${paint('fill', `${reached} ? accentColor : background`)} ${paint('stroke', `${reached} ? accentColor : borderColor`)} stroke-width="2"/>` +
      `<path v-if="${done}" d="M ${cx - 5} 28 l 3.5 3.5 l 6 -7" ${paint('fill', 'none')} ${paint('stroke', '#ffffff')} stroke-width="2"/>` +
      `<text v-if="!(${done})" x="${cx}" y="32" font-size="11" ${paint('fill', `${now} ? '#ffffff' : mutedColor`)}>${n}</text>` +
      label(cx, 58, `{{${titles[index]}}}`, `${reached} ? textColor : mutedColor`, 10)
  }).join('')
}

/** 标签页组：四段页签，当前页签为强调色下划线 + 加粗文字。 */
function tabGroup() {
  const width = 420
  const height = 44
  const centers = [60, 150, 240, 330]
  const titles = ['tab1', 'tab2', 'tab3', 'tab4']
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    line(1, 40, width - 1, 40) +
    centers.map((x, index) => {
      const n = index + 1
      const active = `active === ${n}`
      return `<rect v-if="${active}" x="${x - 30}" y="36" width="60" height="3" rx="1.5" ${paint('fill', 'accentColor')}/>` +
        label(x, 26, `{{${titles[index]}}}`, `${active} ? accentColor : mutedColor`, 11)
    }).join('')
}

/** 分页导航：上一页 + 五个页码 + 下一页，当前页实心。 */
function paginationNav() {
  const width = 340
  const height = 40
  const pages = [74, 110, 146, 182, 218]
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    // 上一页/下一页按钮固定 56 宽：箭头贴内侧，文字居右/居左，二者不重叠。
    rect(8, 7, 56, 26, 'background', 5, 'borderColor', 1) +
    chevron(20, 20, -1) +
    label(38, 24, `{{prevText}}`, 'textColor', 9) +
    pages.map((x, index) => {
      const n = index + 1
      const active = `page === ${n}`
      return `<rect x="${x - 13}" y="7" width="26" height="26" rx="5" ${paint('fill', `${active} ? accentColor : background`)} ${paint('stroke', `${active} ? accentColor : borderColor`)} stroke-width="1"/>` +
        label(x, 24, String(n), `${active} ? '#ffffff' : textColor`, 10)
    }).join('') +
    rect(232, 7, 56, 26, 'background', 5, 'borderColor', 1) +
    chevron(276, 20, 1) +
    label(258, 24, `{{nextText}}`, 'textColor', 9) +
    label(318, 24, `{{totalText}}`, 'mutedColor', 8)
}

/** 底部标签栏：四个图标 + 文字，当前项强调色。 */
function bottomBar() {
  const width = 360
  const height = 64
  const centers = [45, 135, 225, 315]
  const titles = ['item1', 'item2', 'item3', 'item4']
  const icons = [
    'M 36 24 L 45 17 L 54 24 V 31 H 36 Z',
    'M 37 31 V 23 M 42 31 V 19 M 47 31 V 26 M 52 31 V 21',
    'M 38 29 H 52 L 50 25 V 20 A 5 5 0 0 0 40 20 V 25 Z',
    'M 45 19 A 4 4 0 1 0 45 27 A 4 4 0 1 0 45 19 Z M 37 32 Q 45 27 53 32'
  ]
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    centers.map((cx, index) => {
      const n = index + 1
      const active = `active === ${n}`
      return path(icons[index], 'none', `${active} ? accentColor : mutedColor`, 1.8) +
        label(cx, 50, `{{${titles[index]}}}`, `${active} ? accentColor : mutedColor`, 10)
    }).join('')
}

/** 下拉菜单：触发器 + 四项菜单，选中项浅蓝底。 */
function dropdownMenu() {
  const width = 200
  const height = 180
  const rows = [64, 92, 128, 156]
  const items = ['menu1', 'menu2', 'menu3', 'menu4']
  return rect(1, 1, width - 2, 34, 'background', 6, 'borderColor', 1) +
    label(86, 23, `{{triggerText}}`, 'textColor', 11) +
    path('M 168 17 l 5 5 l 5 -5', 'none', 'mutedColor', 1.6) +
    rect(1, 42, width - 2, 136, 'background', 8, 'borderColor', 1) +
    rows.map((y, index) => {
      const n = index + 1
      const active = `selected === ${n}`
      return `<rect v-if="${active}" x="7" y="${y - 15}" width="${width - 14}" height="26" rx="5" ${paint('fill', '#eef4ff')}/>` +
        label(width / 2, y, `{{${items[index]}}}`, `${active} ? accentColor : textColor`, 10) +
        (index === 1 ? line(9, 108, width - 9, 108) : '')
    }).join('')
}

/** 页面标题栏：返回键 + 主副标题 + 导出/新增按钮。 */
function pageHeader() {
  const width = 400
  const height = 64
  return rect(1, 1, width - 2, height - 2, 'background', 8, 'borderColor', 1) +
    `<circle cx="30" cy="32" r="13" ${paint('fill', '#f5f7fa')} ${paint('stroke', 'borderColor')} stroke-width="1"/>` +
    path('M 33 26 L 27 32 L 33 38', 'none', 'textColor', 1.6) +
    label(118, 29, `{{title}}`, 'textColor', 16) +
    label(118, 48, `{{subtitle}}`, 'mutedColor', 10) +
    rect(226, 18, 64, 28, 'background', 6, 'borderColor', 1) +
    label(258, 36, `{{secondaryText}}`, 'textColor', 11) +
    rect(300, 18, 88, 28, 'accentColor', 6) +
    label(344, 36, `{{primaryText}}`, '#ffffff', 11)
}

/** 图标导轨：左侧窄栏 + 五个图标，当前项左侧白色竖条。 */
function iconRail() {
  const width = 72
  const height = 280
  const rows = [84, 130, 176, 222, 258]
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    rect(20, 14, 32, 32, 'accentColor', 9) +
    label(36, 35, 'SZ', '#ffffff', 11) +
    rows.map((cy, index) => {
      const n = index + 1
      const active = `active === ${n}`
      return `<circle cx="36" cy="${cy}" r="12" ${paint('fill', `${active} ? '#eef4ff' : 'none'`)} ${paint('stroke', `${active} ? accentColor : borderColor`)} stroke-width="1.2"/>` +
        `<rect v-if="${active}" x="1" y="${cy - 14}" width="3" height="28" rx="1.5" ${paint('fill', 'accentColor')}/>` +
        `<circle cx="36" cy="${cy}" r="4" ${paint('fill', `${active} ? accentColor : mutedColor`)}/>`
    }).join('')
}

/** 快捷入口宫格：3×2 卡片，每格图标 + 名称 + 数量。 */
function quickGrid() {
  const width = 320
  const height = 180
  const cells = [[16, 44], [114, 44], [212, 44], [16, 108], [114, 108], [212, 108]]
  const titles = ['item1', 'item2', 'item3', 'item4', 'item5', 'item6']
  const counts = ['count1', 'count2', 'count3', 'count4', 'count5', 'count6']
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(width / 2, 26, `{{title}}`, 'textColor', 12) +
    cells.map(([x, y], index) => rect(x, y, 92, 56, '#f8fafc', 8, 'borderColor', 1) +
      `<circle cx="${x + 24}" cy="${y + 20}" r="10" ${paint('fill', '#eef4ff')} ${paint('stroke', 'none')}/>` +
      `<circle cx="${x + 24}" cy="${y + 20}" r="3.5" ${paint('fill', 'accentColor')}/>` +
      label(x + 58, y + 24, `{{${titles[index]}}}`, 'textColor', 10) +
      label(x + 58, y + 42, `{{${counts[index]}}}`, 'mutedColor', 9)
    ).join('')
}

/** 折叠菜单：三个分组标题，首个展开显示两个子项。 */
function collapseMenu() {
  const width = 220
  const height = 160
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    path('M 20 26 l 4 4 l 4 -4', 'none', 'accentColor', 1.4) +
    label(112, 34, `{{group1}}`, 'textColor', 11) +
    line(40, 44, 40, 92) +
    rect(40, 46, 168, 22, '#eef4ff', 5) +
    label(124, 61, `{{child1}}`, 'accentColor', 10) +
    label(124, 84, `{{child2}}`, 'textColor', 10) +
    path('M 24 102 l 4 4 l 4 -4', 'none', 'mutedColor', 1.4) +
    label(112, 110, `{{group2}}`, 'textColor', 11) +
    path('M 28 132 l 4 4 l 4 -4', 'none', 'mutedColor', 1.4) +
    label(112, 140, `{{group3}}`, 'mutedColor', 11)
}

/** 锚点索引：竖向圆点列表，当前锚点强调色 + 左侧竖条。 */
function anchorNav() {
  const width = 160
  const height = 200
  const rows = [48, 78, 108, 138, 168]
  const titles = ['item1', 'item2', 'item3', 'item4', 'item5']
  return rect(1, 1, width - 2, height - 2, 'background', 10, 'borderColor', 1) +
    label(width / 2, 24, `{{title}}`, 'mutedColor', 10) +
    rows.map((y, index) => {
      const n = index + 1
      const active = `active === ${n}`
      return `<rect v-if="${active}" x="6" y="${y - 14}" width="${width - 12}" height="28" rx="5" ${paint('fill', '#eef4ff')}/>` +
        `<rect v-if="${active}" x="6" y="${y - 12}" width="3" height="24" rx="1.5" ${paint('fill', 'accentColor')}/>` +
        `<circle cx="24" cy="${y}" r="${active ? 4 : 3}" ${paint('fill', `${active} ? accentColor : '#c8c9cc'`)}/>` +
        label(94, y + 4, `{{${titles[index]}}}`, `${active} ? accentColor : textColor`, 10)
    }).join('')
}

const sidebarProperties = [
  ...common,
  text('title', '标题', '示例导航'),
  text('item1', '菜单一', '实时监控'),
  text('item2', '菜单二', '设备管理'),
  text('item3', '菜单三', '报警记录'),
  text('item4', '菜单四', '趋势分析'),
  text('item5', '菜单五', '系统设置'),
  number('active', '当前项序号', 2),
  text('footText', '底部说明', 'v1.0 · 示例站点')
]
const topMenuProperties = [
  ...common,
  text('title', '品牌文字', '示例水务'),
  text('menu1', '菜单一', '实时监控'),
  text('menu2', '菜单二', '设备管理'),
  text('menu3', '菜单三', '报表'),
  text('menu4', '菜单四', '设置'),
  number('active', '当前项序号', 1)
]
const breadcrumbProperties = [
  ...common,
  text('rootText', '根级', '首页'),
  text('parentText', '上级', '设备管理'),
  text('currentText', '当前页', '1# 泵房'),
  text('countText', '右侧说明', '共 6 项')
]
const treeProperties = [
  ...common,
  text('title', '标题', '设备树'),
  text('group1', '分组一', '1# 泵房'),
  text('child1', '子项一', '1# 主泵'),
  text('child2', '子项二', '2# 主泵'),
  text('group2', '分组二', '2# 泵房'),
  text('child3', '子项三', '3# 主泵'),
  text('group3', '分组三', '3# 泵房'),
  number('current', '当前节点序号', 1)
]
const stepsProperties = [
  ...common,
  text('step1', '步骤一', '提交申请'),
  text('step2', '步骤二', '审核'),
  text('step3', '步骤三', '执行'),
  text('step4', '步骤四', '归档'),
  number('current', '当前步骤', 3)
]
const tabProperties = [
  ...common,
  text('tab1', '页签一', '实时监控'),
  text('tab2', '页签二', '趋势分析'),
  text('tab3', '页签三', '报警记录'),
  text('tab4', '页签四', '参数设置'),
  number('active', '当前页签', 2)
]
const paginationProperties = [
  ...common,
  text('prevText', '上一页', '上一页'),
  text('nextText', '下一页', '下一页'),
  text('totalText', '总数说明', '共 12 条'),
  number('page', '当前页码', 2)
]
const bottomProperties = [
  ...common,
  text('item1', '标签一', '首页'),
  text('item2', '标签二', '趋势'),
  text('item3', '标签三', '报警'),
  text('item4', '标签四', '我的'),
  number('active', '当前项序号', 1)
]
const dropdownProperties = [
  ...common,
  text('triggerText', '触发器文字', '更多操作'),
  text('menu1', '菜单一', '新增设备'),
  text('menu2', '菜单二', '导出报表'),
  text('menu3', '菜单三', '批量启停'),
  text('menu4', '菜单四', '删除记录'),
  number('selected', '选中项序号', 2)
]
const headerProperties = [
  ...common,
  text('title', '标题', '设备管理'),
  text('subtitle', '副标题', '共 12 台设备'),
  text('secondaryText', '次按钮', '导出'),
  text('primaryText', '主按钮', '新增设备')
]
const railProperties = [
  ...common,
  number('active', '当前项序号', 2)
]
const gridProperties = [
  ...common,
  text('title', '标题', '快捷入口'),
  text('item1', '入口一', '设备'),
  text('count1', '数量一', '12 台'),
  text('item2', '入口二', '报警'),
  text('count2', '数量二', '3 条'),
  text('item3', '入口三', '趋势'),
  text('count3', '数量三', '8 组'),
  text('item4', '入口四', '报表'),
  text('count4', '数量四', '5 份'),
  text('item5', '入口五', '巡检'),
  text('count5', '数量五', '2 项'),
  text('item6', '入口六', '设置'),
  text('count6', '数量六', '4 项')
]
const collapseProperties = [
  ...common,
  text('group1', '分组一', '基础参数'),
  text('child1', '子项一', '运行参数'),
  text('child2', '子项二', '保护参数'),
  text('group2', '分组二', '报警设置'),
  text('group3', '分组三', '高级选项')
]
const anchorProperties = [
  ...common,
  text('title', '标题', '页面索引'),
  text('item1', '锚点一', '运行概览'),
  text('item2', '锚点二', '参数设置'),
  text('item3', '锚点三', '报警记录'),
  text('item4', '锚点四', '历史趋势'),
  text('item5', '锚点五', '维护记录'),
  number('active', '当前锚点', 2)
]

const nav = (id, name, width, height, source, properties) =>
  createSymbol({ category: '导航', id, name, width, height, source, properties })

export const NAV_WIDGET_CODES = {
  sidebar: 'nav-sidebar',
  topMenu: 'nav-top-menu',
  breadcrumb: 'nav-breadcrumb',
  tree: 'nav-tree',
  steps: 'nav-steps',
  tabGroup: 'nav-tab-group',
  pagination: 'nav-pagination',
  bottomBar: 'nav-bottom-bar',
  dropdown: 'nav-dropdown',
  pageHeader: 'nav-page-header',
  iconRail: 'nav-icon-rail',
  quickGrid: 'nav-quick-grid',
  collapseMenu: 'nav-collapse-menu',
  anchor: 'nav-anchor'
}

export const NAV_WIDGETS_PLUGIN = {
  id: 'nav-widgets',
  symbols: [
    nav(NAV_WIDGET_CODES.sidebar, '侧边导航', 200, 280, sidebar(), sidebarProperties),
    nav(NAV_WIDGET_CODES.topMenu, '顶部菜单', 420, 48, topMenu(), topMenuProperties),
    nav(NAV_WIDGET_CODES.breadcrumb, '面包屑', 380, 36, breadcrumbNav(), breadcrumbProperties),
    nav(NAV_WIDGET_CODES.tree, '树形导航', 240, 220, treeNav(), treeProperties),
    nav(NAV_WIDGET_CODES.steps, '步骤导航', 420, 72, stepsNav(), stepsProperties),
    nav(NAV_WIDGET_CODES.tabGroup, '标签页组', 420, 44, tabGroup(), tabProperties),
    nav(NAV_WIDGET_CODES.pagination, '分页导航', 340, 40, paginationNav(), paginationProperties),
    nav(NAV_WIDGET_CODES.bottomBar, '底部标签栏', 360, 64, bottomBar(), bottomProperties),
    nav(NAV_WIDGET_CODES.dropdown, '下拉菜单', 200, 180, dropdownMenu(), dropdownProperties),
    nav(NAV_WIDGET_CODES.pageHeader, '页面标题栏', 400, 64, pageHeader(), headerProperties),
    nav(NAV_WIDGET_CODES.iconRail, '图标导轨', 72, 280, iconRail(), railProperties),
    nav(NAV_WIDGET_CODES.quickGrid, '快捷入口', 320, 180, quickGrid(), gridProperties),
    nav(NAV_WIDGET_CODES.collapseMenu, '折叠菜单', 220, 160, collapseMenu(), collapseProperties),
    nav(NAV_WIDGET_CODES.anchor, '锚点索引', 160, 200, anchorNav(), anchorProperties)
  ]
}
