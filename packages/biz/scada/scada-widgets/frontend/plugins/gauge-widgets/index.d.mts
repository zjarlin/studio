import type { CanvasPlugin } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'

/** 仪表·数值图元的稳定编码：图纸与模板参数都按这里的字符串落库。 */
export const GAUGE_WIDGET_CODES: {
    dial: 'gauge-dial'
    half: 'gauge-half'
    ring: 'gauge-ring'
    bar: 'gauge-bar'
    segment: 'gauge-segment'
    level: 'gauge-level'
    valueCard: 'gauge-value-card'
    valuePair: 'gauge-value-pair'
    counter: 'gauge-counter'
    statusValue: 'gauge-status-value'
    grid: 'gauge-grid'
    delta: 'gauge-delta'
    thresholdBar: 'gauge-threshold-bar'
    sparkValue: 'gauge-spark-value'
}

export const GAUGE_WIDGETS_PLUGIN: CanvasPlugin
