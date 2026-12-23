import {
  Bell,
  Box,
  Collection,
  Connection,
  Cpu,
  DataLine,
  Document,
  EditPen,
  FolderAdd,
  FolderOpened,
  Grid,
  HomeFilled,
  House,
  Key,
  List,
  Monitor,
  OfficeBuilding,
  Operation,
  Picture,
  Plus,
  Postcard,
  QuestionFilled,
  SetUp,
  Switch,
  Tickets,
  User,
  UserFilled,
} from '@element-plus/icons-vue'

/** 页面注册里常用的短图标名（历史入口）。 */
const aliases = new Map(
  Object.entries({
    market: Grid,
    home: HomeFilled,
    gallery: Picture,
    activity: DataLine,
    alert: Bell,
    workflow: Connection,
    drafting: EditPen,
    text: Postcard,
    pen: EditPen,
    network: Switch,
    desktop: Monitor,
    box: Box,
    layers: Collection,
    blocks: SetUp,
    function: Operation,
    document: Document,
    grid: Grid,
    user: User,
  }),
)

/** 运行期资源 / 视图管理下发的 `ep:*` 图标；与 ViewManagement.vue 的候选表保持同一套。 */
const elementIcons = new Map(
  Object.entries({
    'ep:box': Box,
    'ep:collection': Collection,
    'ep:cpu': Cpu,
    'ep:document': Document,
    'ep:edit-pen': EditPen,
    'ep:folder-add': FolderAdd,
    'ep:folder-opened': FolderOpened,
    'ep:grid': Grid,
    'ep:home': HomeFilled,
    'ep:house': House,
    'ep:key': Key,
    'ep:list': List,
    'ep:monitor': Monitor,
    'ep:office-building': OfficeBuilding,
    'ep:plus': Plus,
    'ep:postcard': Postcard,
    'ep:question-filled': QuestionFilled,
    'ep:tickets': Tickets,
    'ep:user': User,
    'ep:user-filled': UserFilled,
  }),
)


/** 目录没有页面声明，按名称给一个稳定图标；未登记的一律用图层图标。 */
const directoryIcons = new Map(
  Object.entries({
    系统管理: 'blocks',
    日志管理: 'document',
    RBAC: 'user',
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
  return aliases.get(name) ?? elementIcons.get(name) ?? (name === 'page' ? Document : Cpu)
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
