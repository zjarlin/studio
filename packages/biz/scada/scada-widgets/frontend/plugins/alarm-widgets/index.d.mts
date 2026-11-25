import type { CanvasPlugin } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'

/** 报警图元的稳定编码：图纸与模板参数都按这里的字符串落库。 */
export const ALARM_WIDGET_CODES: {
    bar: 'alarm-bar'
    bell: 'alarm-bell'
    list: 'alarm-list'
    table: 'alarm-table'
    ackCard: 'alarm-ack-card'
    levelLight: 'alarm-level-light'
    stats: 'alarm-stats'
    trend: 'alarm-trend'
    detail: 'alarm-detail'
    dialog: 'alarm-dialog'
    sound: 'alarm-sound'
    shelve: 'alarm-shelve'
    linkage: 'alarm-linkage'
    timeline: 'alarm-timeline'
}

export const ALARM_WIDGETS_PLUGIN: CanvasPlugin
