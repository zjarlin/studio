import { resolveIcon } from '@ui-kit/components/icon/icons'
import {
  Document,
  Folder,
  Grid,
  HomeFilled,
  Key,
  Menu,
  Setting,
  Tickets,
  User,
  Tools
} from '@element-plus/icons-vue'
const icons = {
  home: HomeFilled,
  table: Grid,
  tree: Tickets,
  page: Document,
  user: User,
  key: Key,
  menu: Menu,
  setting: Setting,
  folder: Folder,
  system: Setting,
  infra: Tools
}
// 菜单行的 `icon` 是可选的：没有图标时返回 `undefined`，由调用方的 `:is` 渲染成空，
// 不要在入口处强制成空串再让 `resolveIcon` 去找一个叫 "" 的图标。
export const iconFor = (name?: string) =>
  name ? icons[name as keyof typeof icons] || resolveIcon(name) : undefined
