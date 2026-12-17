import {
  Document,
  Grid,
  HomeFilled,
  Picture,
  DataLine,
  Bell,
  Connection,
  EditPen,
  Collection,
  Monitor,
  Box,
  Cpu,
  SetUp,
  Postcard,
  Switch,
  Operation,
} from '@element-plus/icons-vue'
const icons = new Map(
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
  }),
)
export const iconFor = (name?: string) => {
  if (!name) return undefined
  return icons.get(name) ?? (name === 'page' ? Document : Cpu)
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
