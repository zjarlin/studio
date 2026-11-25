import type { CanvasPlugin } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'

/** 基础控件的稳定图元编码：图纸与模板参数都按这里的字符串落库。 */
export const CONTROL_WIDGET_CODES: {
    primaryButton: 'control-button-primary'
    dangerButton: 'control-button-danger'
    buttonGroup: 'control-button-group'
    toggleSwitch: 'control-toggle-switch'
    knob: 'control-knob'
    indicatorLight: 'control-indicator-light'
    lightBank: 'control-light-bank'
    valueDisplay: 'control-value-display'
    sparkline: 'control-sparkline'
    barChart: 'control-bar-chart'
    alarmBadge: 'control-alarm-badge'
    alarmBanner: 'control-alarm-banner'
    dialog: 'control-dialog'
    tabs: 'control-tabs'
}

export const CONTROL_WIDGETS_PLUGIN: CanvasPlugin
