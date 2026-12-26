import type { Settings } from './model'

export const DEFAULT_TITLE = 'Std Studio'
export const DEFAULT_THEME_COLOR = '#2876ef'
export const DEFAULT_LOGO = ''

const PLATFORM_PATH = 'M448 832v-64h128v64h192v64H256v-64zM128 704V128h768v576z'
const faviconSvg =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
  `<rect width="64" height="64" rx="15" fill="${DEFAULT_THEME_COLOR}"/>` +
  `<path fill="#fff" transform="translate(5.333 5.333) scale(.052083)" d="${PLATFORM_PATH}"/></svg>`

export const DEFAULT_FAVICON = `data:image/svg+xml,${encodeURIComponent(faviconSvg)}`

export const appTitle = (settings: Pick<Settings, 'title'>): string =>
  settings.title.trim() || DEFAULT_TITLE

const hexColor = /^#[0-9a-f]{6}$/i

const mixHex = (a: string, b: string, weightA: number): string => {
  let out = '#'
  for (let i = 1; i < 7; i += 2) {
    const c1 = parseInt(a.slice(i, i + 2), 16)
    const c2 = parseInt(b.slice(i, i + 2), 16)
    out += Math.round(c1 * weightA + c2 * (1 - weightA))
      .toString(16)
      .padStart(2, '0')
  }
  return out
}

const rgbOf = (color: string): [number, number, number] => [
  parseInt(color.slice(1, 3), 16),
  parseInt(color.slice(3, 5), 16),
  parseInt(color.slice(5, 7), 16),
]

/** 把设置投影到文档：暗色模式、主色变量和浏览器标签图标。 */
export function applyTheme(
  root: HTMLElement,
  settings: Pick<Settings, 'dark' | 'themeColor' | 'logo'>,
): void {
  const primary = hexColor.test(settings.themeColor) ? settings.themeColor : DEFAULT_THEME_COLOR
  // 插件与画布通过 html 主题类识别明暗；浅色也必须显式写入，不能把缺省类留给插件猜。
  root.classList.toggle('dark', settings.dark)
  root.classList.toggle('light', !settings.dark)
  root.style.colorScheme = settings.dark ? 'dark' : 'light'
  root.style.setProperty('--el-color-primary', primary)
  root.style.setProperty('--el-color-primary-rgb', rgbOf(primary).join(', '))
  for (const level of [3, 5, 7, 8, 9]) {
    root.style.setProperty(
      `--el-color-primary-light-${level}`,
      mixHex(settings.dark ? '#141414' : '#ffffff', primary, level / 10),
    )
  }
  root.style.setProperty('--el-color-primary-dark-2', mixHex('#000000', primary, 0.2))

  if (typeof document === 'undefined') return
  let link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]')
  if (!link) {
    link = document.createElement('link')
    link.rel = 'icon'
    document.head.append(link)
  }
  link.href = settings.logo || DEFAULT_FAVICON
}

/** 把组件库皮肤写到文档根，CSS 与皮肤注册表都读这个属性。 */
export function applyUiStyle(root: HTMLElement, uiStyle: string): void {
  root.dataset.uiStyle = uiStyle || 'element-plus'
}
