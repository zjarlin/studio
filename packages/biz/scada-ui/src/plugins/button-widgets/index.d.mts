import type { CanvasPlugin } from '../../../../../common/canvas-kernel/src/plugin/types.d.mts'

/** 按钮图元的稳定编码：图纸与模板参数都按这里的字符串落库。 */
export const BUTTON_WIDGET_CODES: {
  icon: 'button-icon'
  iconText: 'button-icon-text'
  success: 'button-success'
  warning: 'button-warning'
  ghost: 'button-ghost'
  link: 'button-link'
  round: 'button-round'
  emergency: 'button-emergency'
  toggle: 'button-toggle'
  segmented: 'button-segmented'
  checkbox: 'button-checkbox'
  loading: 'button-loading'
  toolBar: 'button-toolbar'
  fab: 'button-fab'
  stepper: 'button-stepper'
  dropdown: 'button-dropdown'
  reset: 'button-reset'
  badge: 'button-badge'
}

export const BUTTON_WIDGETS_PLUGIN: CanvasPlugin
