/** 页面注册里常用的短图标名（历史入口）。 */
const aliases = new Map(
  Object.entries({
    market: 'ep:grid',
    home: 'ep:home-filled',
    gallery: 'ep:picture',
    activity: 'ep:data-line',
    alert: 'ep:bell',
    workflow: 'ep:connection',
    drafting: 'ep:edit-pen',
    text: 'ep:postcard',
    pen: 'ep:edit-pen',
    network: 'ep:switch',
    desktop: 'ep:monitor',
    box: 'ep:box',
    layers: 'ep:collection',
    blocks: 'ep:set-up',
    function: 'ep:operation',
    document: 'ep:document',
    grid: 'ep:grid',
    user: 'ep:user',
  }),
)

/** 运行期资源 / 视图管理下发的 `ep:*` 图标；与 ViewManagement.vue 的候选表保持同一套。 */
const elementIcons = new Map(
  Object.entries({
    'ep:box': 'ep:box',
    'ep:collection': 'ep:collection',
    'ep:cpu': 'ep:cpu',
    'ep:document': 'ep:document',
    'ep:edit-pen': 'ep:edit-pen',
    'ep:folder-add': 'ep:folder-add',
    'ep:folder-opened': 'ep:folder-opened',
    'ep:grid': 'ep:grid',
    'ep:home': 'ep:home-filled',
    'ep:house': 'ep:house',
    'ep:key': 'ep:key',
    'ep:list': 'ep:list',
    'ep:monitor': 'ep:monitor',
    'ep:office-building': 'ep:office-building',
    'ep:plus': 'ep:plus',
    'ep:postcard': 'ep:postcard',
    'ep:question-filled': 'ep:question-filled',
    'ep:tickets': 'ep:tickets',
    'ep:user': 'ep:user',
    'ep:user-filled': 'ep:user-filled',
  }),
)


/** 目录没有页面声明，按名称给一个稳定图标；未登记的一律用图层图标。 */
const directoryIcons = new Map(
  Object.entries({
    系统管理: 'blocks',
    日志管理: 'document',
    RBAC: 'user',
    组织与权限: 'user',
    租户管理: 'office-building',
    审计日志: 'document',
    平台配置: 'set-up',
    基础设施: 'desktop',
    业务管理: 'workflow',
    物联网: 'activity',
    资产管理: 'box',
    消息管理: 'alert',
    邮件管理: 'text',
    短信管理: 'network',
    站内信管理: 'alert',
    运维管理: 'workflow',
  }),
)

export const directoryIconFor = (name?: string) => (name ? directoryIcons.get(name) ?? 'layers' : undefined)

export const iconFor = (name?: string) => {
  if (!name) return undefined
  // 只有候选表里登记过的 `ep:*` 才认；未知名字落到 `ep:cpu`，不留一个画不出来的空图标。
  if (name.startsWith('svg-icon:')) return name
  return aliases.get(name) ?? elementIcons.get(name) ?? (name === 'page' ? 'ep:document' : 'ep:cpu')
}

const labels = new Map(
  Object.entries({
    'app.tabs': '已打开的页面',
    'app.closeTab': '关闭',
    'app.lightMode': '浅色模式',
    'app.darkMode': '深色模式',
    'tabs.scrollLeft': '向左滚动',
    'tabs.scrollRight': '向右滚动',
    'tabs.refresh': '刷新',
    'tabs.actions': '页签操作',
    'tabs.closeCurrent': '关闭当前',
    'tabs.closeOther': '关闭其他',
    'tabs.closeLeft': '关闭左侧',
    'tabs.closeRight': '关闭右侧',
    'tabs.closeAll': '关闭全部',
  }),
)
export const t = (key: string) => labels.get(key) ?? key
