import type { CanvasPlugin } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'

/** 指示灯图元的稳定编码：图纸与模板参数都按这里的字符串落库。 */
export const INDICATOR_WIDGET_CODES: {
    round: 'light-round'
    square: 'light-square'
    labeled: 'light-labeled'
    tower: 'light-tower'
    miniTower: 'light-tower-mini'
    panel: 'light-panel'
    flash: 'light-flash'
    pill: 'light-pill'
    valve: 'light-valve'
    plaque: 'light-run-stop'
    buzzer: 'light-buzzer'
    strip: 'light-strip'
    matrix: 'light-matrix'
    dot: 'light-dot'
    ring: 'light-ring'
    dual: 'light-dual'
    trio: 'light-trio'
    tag: 'light-tag'
    count: 'light-count'
    door: 'light-door'
    signal: 'light-signal'
    battery: 'light-battery'
    steps: 'light-steps'
    legend: 'light-legend'
    fan: 'light-fan'
    zone: 'light-zone'
}

export const INDICATOR_WIDGETS_PLUGIN: CanvasPlugin
