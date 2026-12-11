import type { Token } from '@zjarlin/cordis-ext/resolver'
import type { NavigationItem } from '@zjarlin/navigation/menu'
import type { ComputedRef } from 'vue'

/** 同一布局子树共用的导航与设置入口。 */
export const MENU_ITEMS: Token<ComputedRef<NavigationItem[]>> = Symbol.for('zjarlin.layout.menu-items')
export const OPEN_SETTINGS: Token<(tab?: string) => void> = Symbol.for('zjarlin.layout.open-settings')

export { HOST_LAYOUT_PLUGINS } from './host-plugins.ts'
