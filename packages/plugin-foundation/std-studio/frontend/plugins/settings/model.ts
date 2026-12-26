import { MENU_MODES, type MenuMode } from '../layout/menuMode'
import { DEFAULT_LOGO, DEFAULT_THEME_COLOR, DEFAULT_TITLE } from './brand'

export type PageAgentPanelPosition = 'top' | 'bottom'

/** 已装配组件皮肤的注册标识；可用清单由皮肤注册表动态提供，设置层不维护固定枚举。 */
export type UiStyle = string

export interface Settings {
  dark: boolean
  showTagsView: boolean
  showTagsIcon: boolean
  showLogo: boolean
  showBreadcrumb: boolean
  autoHideHeader: boolean
  headerCollapsed: boolean
  uniqueOpened: boolean
  menuMode: MenuMode
  collapsed: boolean
  compact: boolean
  pageAgentPanelPosition: PageAgentPanelPosition
  /** 当前 UI 皮肤，对应 `@zjarlin/ui-overlay/ui-skin` 里的注册名。 */
  uiStyle: UiStyle
  title: string
  logo: string
  themeColor: string
}

const hexColor = /^#[0-9a-f]{6}$/i
const logoDataUrl = /^data:image\/(?:svg\+xml|png|jpeg|webp|x-icon|vnd\.microsoft\.icon);/i

const boolean = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback

const menuMode = (value: unknown, fallback: MenuMode): MenuMode =>
  typeof value === 'string' && (MENU_MODES as readonly string[]).includes(value)
    ? value as MenuMode
    : fallback

const uiStyle = (value: unknown, fallback: UiStyle): UiStyle => {
  if (typeof value !== 'string') {
    return fallback
  }
  const normalized = value.trim()
  return normalized ? normalized.slice(0, 64) : fallback
}

const pageAgentPanelPosition = (
  value: unknown,
  fallback: PageAgentPanelPosition,
): PageAgentPanelPosition =>
  value === 'bottom' || value === 'top' ? value : fallback

export const defaultSettings = (): Settings => ({
  dark: false,
  showTagsView: true,
  showTagsIcon: true,
  showLogo: true,
  showBreadcrumb: true,
  autoHideHeader: false,
  headerCollapsed: false,
  uniqueOpened: true,
  // 当前宿主一直使用顶部菜单；首次升级不能因为组件库默认侧栏而突然改变既有画面。
  menuMode: 'top',
  collapsed: false,
  compact: false,
  pageAgentPanelPosition: 'top',
  uiStyle: 'element-plus',
  title: DEFAULT_TITLE,
  logo: DEFAULT_LOGO,
  themeColor: DEFAULT_THEME_COLOR,
})

export const normalizeSettings = (raw: unknown, fallback: Settings): Settings => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback
  const stored = raw as Record<string, unknown>
  return {
    dark: boolean(stored.dark, fallback.dark),
    // 旧键继续读取一次，下一次保存自然迁移到与共享布局包一致的字段名。
    showTagsView: boolean(stored.showTagsView, boolean(stored.showTabs, fallback.showTagsView)),
    showTagsIcon: boolean(stored.showTagsIcon, boolean(stored.showIcons, fallback.showTagsIcon)),
    showLogo: boolean(stored.showLogo, boolean(stored.showBrand, fallback.showLogo)),
    showBreadcrumb: boolean(stored.showBreadcrumb, fallback.showBreadcrumb),
    autoHideHeader: boolean(stored.autoHideHeader, fallback.autoHideHeader),
    headerCollapsed: boolean(stored.headerCollapsed, fallback.headerCollapsed),
    uniqueOpened: boolean(stored.uniqueOpened, fallback.uniqueOpened),
    menuMode: menuMode(stored.menuMode, fallback.menuMode),
    collapsed: boolean(stored.collapsed, fallback.collapsed),
    compact: boolean(stored.compact, fallback.compact),
    pageAgentPanelPosition: pageAgentPanelPosition(
      stored.pageAgentPanelPosition,
      fallback.pageAgentPanelPosition,
    ),
    uiStyle: uiStyle(stored.uiStyle, fallback.uiStyle),
    title: typeof stored.title === 'string' ? stored.title.slice(0, 40) : fallback.title,
    logo:
      typeof stored.logo === 'string' &&
      stored.logo.length <= 2_000_000 &&
      logoDataUrl.test(stored.logo)
        ? stored.logo
        : fallback.logo,
    themeColor:
      typeof stored.themeColor === 'string' && hexColor.test(stored.themeColor)
        ? stored.themeColor
        : fallback.themeColor,
  }
}
