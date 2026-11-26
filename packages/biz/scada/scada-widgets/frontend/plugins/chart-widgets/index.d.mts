import type { CanvasPlugin } from '@zjarlin/canvas-kernel/plugin/types'

/** 趋势·图表图元的稳定编码：图纸与模板参数都按这里的字符串落库。 */
export const CHART_WIDGET_CODES: {
    line: 'chart-line'
    area: 'chart-area'
    multiLine: 'chart-multi-line'
    bar: 'chart-bar'
    barHorizontal: 'chart-bar-horizontal'
    stack: 'chart-stack'
    pie: 'chart-pie'
    donut: 'chart-donut'
    rose: 'chart-rose'
    share: 'chart-share'
    radar: 'chart-radar'
    scatter: 'chart-scatter'
    heatmap: 'chart-heatmap'
    gantt: 'chart-gantt'
}

export const CHART_WIDGETS_PLUGIN: CanvasPlugin
