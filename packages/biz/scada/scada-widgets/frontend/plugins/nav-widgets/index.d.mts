import type { CanvasPlugin } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'

/** 导航图元的稳定编码：图纸与模板参数都按这里的字符串落库。 */
export const NAV_WIDGET_CODES: {
    sidebar: 'nav-sidebar'
    topMenu: 'nav-top-menu'
    breadcrumb: 'nav-breadcrumb'
    tree: 'nav-tree'
    steps: 'nav-steps'
    tabGroup: 'nav-tab-group'
    pagination: 'nav-pagination'
    bottomBar: 'nav-bottom-bar'
    dropdown: 'nav-dropdown'
    pageHeader: 'nav-page-header'
    iconRail: 'nav-icon-rail'
    quickGrid: 'nav-quick-grid'
    collapseMenu: 'nav-collapse-menu'
    anchor: 'nav-anchor'
}

export const NAV_WIDGETS_PLUGIN: CanvasPlugin
