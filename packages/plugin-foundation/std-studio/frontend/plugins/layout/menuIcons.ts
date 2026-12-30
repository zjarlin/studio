/** 目录默认图标：目录没有页面声明，按名称给一个无头图标短名；未登记的一律用图层图标。 */
const directoryIcons = new Map(
  Object.entries({
    系统管理: 'set-up',
    日志管理: 'document',
    组织权限: 'users',
    基础设施: 'monitor',
    业务管理: 'connection',
    物联网: 'data-line',
    资产管理: 'box',
    消息管理: 'bell',
    邮件管理: 'postcard',
    短信管理: 'switch',
    站内信管理: 'bell',
    运维管理: 'connection',
  }),
)

export const directoryIconFor = (name?: string) => (name ? directoryIcons.get(name) ?? 'collection' : undefined)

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
