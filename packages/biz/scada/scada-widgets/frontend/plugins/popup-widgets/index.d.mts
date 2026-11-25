import type { CanvasPlugin } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'

/** 弹窗图元的稳定编码：图纸与模板参数都按这里的字符串落库。 */
export const POPUP_WIDGET_CODES: {
    confirm: 'popup-confirm'
    alert: 'popup-alert'
    form: 'popup-form'
    prompt: 'popup-prompt'
    step: 'popup-step'
    drawer: 'popup-drawer'
    leftDrawer: 'popup-drawer-left'
    popconfirm: 'popup-popconfirm'
    toast: 'popup-toast'
    notification: 'popup-notification'
    tooltip: 'popup-tooltip'
    contextMenu: 'popup-context-menu'
    mask: 'popup-mask'
    floatWindow: 'popup-float'
}

export const POPUP_WIDGETS_PLUGIN: CanvasPlugin
