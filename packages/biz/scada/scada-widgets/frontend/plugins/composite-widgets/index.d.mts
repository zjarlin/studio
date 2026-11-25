import type { CanvasPlugin } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'

/** 组合控件的稳定图元编码：图纸与模板参数都按这里的字符串落库。 */
export const COMPOSITE_WIDGET_CODES: {
    devicePanel: 'composite-device-panel'
    deviceCard: 'composite-device-card'
    switchCard: 'composite-switch-card'
    startConditions: 'composite-start-conditions'
    parameterForm: 'composite-parameter-form'
    dataTable: 'composite-data-table'
    infoCard: 'composite-info-card'
    groupBox: 'composite-group-box'
    deviceList: 'composite-device-list'
    eventTimeline: 'composite-event-timeline'
    deviceProfile: 'composite-device-profile'
    collapsePanel: 'composite-collapse-panel'
    sectionHeader: 'composite-section-header'
    userCard: 'composite-user-card'
    alarmList: 'composite-alarm-list'
    trendCard: 'composite-trend-card'
    gaugeCard: 'composite-gauge-card'
    statusBoard: 'composite-status-board'
    processStrip: 'composite-process-strip'
    statCard: 'composite-stat-card'
    paginationBar: 'composite-pagination-bar'
    breadcrumb: 'composite-breadcrumb'
    stepBar: 'composite-step-bar'
    progressCard: 'composite-progress-card'
    alarmLegend: 'composite-alarm-legend'
    sliderField: 'composite-slider-field'
}

export const COMPOSITE_WIDGETS_PLUGIN: CanvasPlugin
