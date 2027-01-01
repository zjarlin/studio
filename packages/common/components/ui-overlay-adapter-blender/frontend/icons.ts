import { defineComponent, h, type PropType } from 'vue'

const paths: Record<string, string> = {
	circle: "M8 13.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11Z",
	more: "M3 8h.01M8 8h.01M13 8h.01",
  plus: 'M8 3v10M3 8h10',
  delete: 'M3 4h10M6 4V2.8h4V4m-5.5.8.7 9.2h5.6l.7-9.2M6.4 7v5M9.6 7v5',
  refresh: 'M13 5.5A5.5 5.5 0 1 0 13.5 10M13 2v3.5H9.5',
  grid: 'M2.5 2.5h4v4h-4zm7 0h4v4h-4zm-7 7h4v4h-4zm7 0h4v4h-4z',
  list: 'M3 3.5h10M3 8h10M3 12.5h10',
  download: 'M8 2v8m0 0 3-3m-3 3L5 7M2.5 13.5h11',
  upload: 'M8 13V5m0 0L5 8m3-3 3 3M2.5 2.5h11',
  search: 'M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm3.5-1.5L14 14',
  setting: 'M8 10.2A2.2 2.2 0 1 0 8 5.8a2.2 2.2 0 0 0 0 4.4Zm5.2-2.2.9 1.6-1.2 1.2.1 1.9-1.8.8-1.3-1.3-1.8.7-.9-1.6-1.7-.8.2-1.9L4.5 7.4l.8-1.8L7.1 5l.8-1.8 1.9.2 1.3-1.2 1.6.9 1.8-.2.2 1.9 1.2 1.3-.9 1.8Z',
  connection: 'M5.5 10.5 3 13m8.5-8.5L14 2M4 2l2.5 2.5-2 2L2 4zm8 12 2-2-2.5-2.5-2 2zM7 9l2-2',
  arrowRight: 'M3 8h9m-3.5-3.5L12 8l-3.5 3.5',
  openWindow: 'M6.5 2.5H2.5v11h11V10M9 2h5v5M14 2 7.5 8.5',
  arrowDown: 'M3 5.5 8 10l5-4.5',
  arrowUp: 'M3 10.5 8 6l5 4.5',
  edit: 'm3 13 1-4 6.5-6.5 3 3L7 12zm6-9 3 3',
  monitor: 'M2 3h12v8H2zm4 11h4m-2-3v3',
  question: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Zm-2.2-8a2.2 2.2 0 1 1 3.3 1.9c-.8.5-1.1.9-1.1 1.8M8 12h.01',
  info: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Zm0-6v3m0-5h.01',
  folder: 'M2 4h4l1.5 2H14v7H2z',
  folderOpen: 'M2 4h4l1.5 2H13l-2 7H2zm0 2h11',
  warning: 'M8 2 15 14H1zm0 4v4m0 2h.01',
  loading: 'M8 2a6 6 0 1 0 6 6',
  star: 'm8 2 1.8 4 4.2.5-3.1 3 .9 4.2L8 11.5l-3.8 2.2.9-4.2-3.1-3L6.2 6z',
  aim: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Zm0-4a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 1v3m0 8v3M1 8h3m8 0h3',
  cpu: 'M5 5h6v6H5zM3 3h10v10H3zM6 1v2m4-2v2M6 13v2m4-2v2M1 6h2m-2 4h2m10-4h2m-2 4h2',
  box: 'm8 1.5 6 3v7l-6 3-6-3v-7zm0 0v7m6-4-6 4-6-4',
  copy: 'M5 4h8v9H5zM3 11V2h8',
  files: 'M4 3h6l3 3v8H4zM10 3v3h3',
  lock: 'M4 7h8v7H4zM5.5 7V5a2.5 2.5 0 0 1 5 0v2',
  user: 'M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5 6c.5-2.5 2.2-4 5-4s4.5 1.5 5 4',
  close: 'm4 4 8 8M12 4l-8 8',
  fullscreen: 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4',
  picture: 'M2 3h12v10H2zm2 7 3-3 2 2 2-3 3 4M5 6h.01',
  link: 'M6.5 9.5 4.8 11.2a2.4 2.4 0 0 1-3.4-3.4l2.5-2.5A2.4 2.4 0 0 1 7.3 6M9.5 6.5l1.7-1.7a2.4 2.4 0 0 1 3.4 3.4l-2.5 2.5A2.4 2.4 0 0 1 8.7 10M5.8 10.2l4.4-4.4',
  check: 'm3 8.5 3.2 3.2L13 5',
  calendar: 'M3 4h10v10H3zM3 7h10M5.5 2v4M10.5 2v4',
  key: 'M9.5 3a3.5 3.5 0 1 0 2.6 5.8L14 7.5V10h-2v2H9.5l-1.2-1.2M7 7h.01',
  message: 'M2 3h12v8H8l-3 3v-3H2z',
  phone: 'M4 2h3l1 3-2 1a8 8 0 0 0 4 4l1-2 3 1v3c-6 0-10-4-10-10',
  document: 'M4 2h6l3 3v9H4zM10 2v3h3M6 8h5M6 11h5',
  bell: 'M8 2a4 4 0 0 1 4 4v3l1.5 2h-11L4 9V6a4 4 0 0 1 4-4Zm-1.5 11h3',
  lightning: 'M9 1 3 9h4l-1 6 7-9H9z',
  magnet: 'M4 3v5a4 4 0 0 0 8 0V3h-3v5a1 1 0 0 1-2 0V3zm0 3h3m2 0h3',
  coin: 'M8 13.5A5.5 5.5 0 1 0 8 2.5a5.5 5.5 0 0 0 0 11Zm0-3v-5m-1.8 2.5h3.6',
  zoomIn: 'M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm3.5-1.5L14 14M5 7h4M7 5v4',
  zoomOut: 'M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm3.5-1.5L14 14M5 7h4',
  clock: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Zm0-9v3.5l2.5 1.5'
}

const aliases: Record<string, string> = {
  TopRight: 'arrowRight', DArrowLeft: 'arrowLeft', DArrowRight: 'arrowRight', ArrowRight: 'arrowRight', ArrowLeft: 'arrowLeft',
  ArrowDown: 'arrowDown', ArrowUp: 'arrowUp', Delete: 'delete', EditPen: 'edit', Edit: 'edit', RefreshLeft: 'refresh', RefreshRight: 'refresh',
  QuestionFilled: 'question', InfoFilled: 'info', WarningFilled: 'warning', CircleCheck: 'check', Check: 'check', Close: 'close',
  FullScreen: 'fullscreen', Loading: 'loading', StarFilled: 'star', Aim: 'aim', Cpu: 'cpu', Box: 'box', CopyDocument: 'copy',
  Files: 'files', FolderAdd: 'folder', FolderOpened: 'folderOpen', Folder: 'folder', Lock: 'lock', User: 'user', Picture: 'picture',
  Link: 'link', Collection: 'files', Flag: 'star', DataLine: 'connection', Lightning: 'lightning', Switch: 'connection', List: 'list',
  DocumentAdd: 'document', Magnet: 'magnet', PriceTag: 'folder', Rank: 'grid', Tickets: 'files', ZoomIn: 'zoomIn', ZoomOut: 'zoomOut',
  TrendCharts: 'connection', Calendar: 'calendar', Key: 'key', Message: 'message', OfficeBuilding: 'monitor', Phone: 'phone',
  Postcard: 'document', Coin: 'coin', Document: 'document', Bell: 'bell', VideoPause: 'pause', VideoPlay: 'play', Grid: 'grid',
  Monitor: 'monitor', Setting: 'setting', Search: 'search', Download: 'download', Upload: 'upload', Plus: 'plus', Refresh: 'refresh',
  Connection: 'connection', Operation: 'setting', MagicStick: 'lightning', Expand: 'fullscreen', Fold: 'fullscreen', SetUp: 'setting',
  Odometer: 'aim', PictureFilled: 'picture', View: 'monitor', Clock: 'clock'
}

const fallbackIconName = Object.keys(paths)[0] ?? 'plus'

/** 把任意图标名（含 `ep:` 全名与各种写法）解析成 BUI 路径表里的 key。 */
export function resolveBuiIconPath(name: string): string {
  return canonicalIconName(name)
}

/**
 * 把 `ep:arrow-up` / `arrow-up` / `ArrowUp` / `arrowUp` 规整成本包 keys 的 camelCase；
 * 认不出来的 iconify 名回落 `fallbackIconName`，至少不会渲染一个空的 `<path>`。
 */
function canonicalIconName(raw: string): string {
  const value = raw.trim()
  if (!value) return 'grid'
  const head = value.replace(/^[a-z0-9-]+:/i, '')
  // kebab-case → camelCase（arrow-up → arrowUp），再对别名表做一次大小写无关匹配。
  const camel = head.replace(/-([a-z0-9])/gi, (_, ch: string) => ch.toUpperCase())
  if (paths[camel]) return camel
  const lowered = camel.toLowerCase()
  const pathKey = Object.keys(paths).find((key) => key.toLowerCase() === lowered)
  if (pathKey) return pathKey
  const alias = Object.keys(aliases).find((key) => key.toLowerCase() === lowered)
  if (alias) return aliases[alias]
  if (aliases[camel]) return aliases[camel]
  return fallbackIconName
}

export const BuiIconBase = defineComponent({
  name: 'BuiIconBase',
  props: {
    name: { type: String, default: 'grid' },
    size: { type: [Number, String], default: 16 },
    color: { type: String, default: 'currentColor' },
    strokeWidth: { type: [Number, String], default: 1.35 }
  },
  setup(props) {
    const resolved = () => {
      const name = canonicalIconName(props.name)
      return aliases[name] ?? name
    }
    return () => {
      const key = resolved()
      return h('svg', {
        class: ['bui-icon', `bui-icon--${key}`],
        width: props.size,
        height: props.size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: props.color,
        'stroke-width': props.strokeWidth,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
        focusable: 'false'
      }, [h('path', { d: paths[key] })])
    }
  }
})

function icon(name: string) {
  return defineComponent({
    name: `BuiIcon${name}`,
    props: { size: { type: [Number, String], default: 16 }, color: { type: String, default: 'currentColor' } },
    setup(props) { return () => h(BuiIconBase, { name, size: props.size, color: props.color }) }
  })
}

export const Plus = icon('plus')
export const Delete = icon('delete')
export const Refresh = icon('refresh')
export const RefreshLeft = icon('refresh')
export const RefreshRight = icon('refresh')
export const Grid = icon('grid')
export const List = icon('list')
export const Location = icon('aim')
export const Circle = icon('circle')
export const MoreFilled = icon('list')
export const Download = icon('download')
export const Upload = icon('upload')
export const Search = icon('search')
export const Setting = icon('setting')
export const Connection = icon('connection')
export const ArrowRight = icon('arrowRight')
export const ArrowLeft = icon('arrowRight')
export const ArrowUp = icon('arrowUp')
export const ArrowDown = icon('arrowDown')
export const EditPen = icon('edit')
export const Edit = icon('edit')
export const Monitor = icon('monitor')
export const QuestionFilled = icon('question')
export const InfoFilled = icon('info')
export const Folder = icon('folder')
export const FolderOpened = icon('folderOpen')
export const FolderAdd = icon('folder')
export const View = icon('monitor')
export const WarningFilled = icon('warning')
export const Loading = icon('loading')
export const StarFilled = icon('star')
export const Aim = icon('aim')
export const Cpu = icon('cpu')
export const Odometer = icon('aim')
export const Clock = icon('clock')
export const Box = icon('box')
export const CopyDocument = icon('copy')
export const Files = icon('files')
export const Lock = icon('lock')
export const SetUp = icon('setting')
export const User = icon('user')
export const FullScreen = icon('fullscreen')
export const Close = icon('close')
export const Expand = icon('fullscreen')
export const Fold = icon('fullscreen')
export const MagicStick = icon('lightning')
export const Operation = icon('setting')
export const Paperclip = icon('link')
export const Picture = icon('picture')
export const Link = icon('link')
export const Collection = icon('files')
export const Flag = icon('star')
export const DataLine = icon('connection')
export const Lightning = icon('lightning')
export const Switch = icon('connection')
export const DocumentAdd = icon('document')
export const Magnet = icon('magnet')
export const PriceTag = icon('folder')
export const Rank = icon('grid')
export const Tickets = icon('files')
export const ZoomIn = icon('zoomIn')
export const ZoomOut = icon('zoomOut')
export const Check = icon('check')
export const TrendCharts = icon('connection')
export const Calendar = icon('calendar')
export const CircleCheck = icon('check')
export const Key = icon('key')
export const Message = icon('message')
export const OfficeBuilding = icon('monitor')
export const Phone = icon('phone')
export const Postcard = icon('document')
export const TopRight = icon('arrowRight')
export const Coin = icon('coin')
export const DArrowLeft = icon('arrowLeft')
export const DArrowRight = icon('arrowRight')
export const Document = icon('document')
export const Bell = icon('bell')
export const VideoPause = icon('pause')
export const VideoPlay = icon('play')
