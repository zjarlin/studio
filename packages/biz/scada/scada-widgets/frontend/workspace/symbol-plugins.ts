import type { CanvasPlugin } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'
import { ALARM_DASHBOARD_PLUGIN } from '../plugins/alarm-dashboard/index.mjs'
import { ALARM_WIDGETS_PLUGIN } from '../plugins/alarm-widgets/index.mjs'
import { BUTTON_WIDGETS_PLUGIN } from '../plugins/button-widgets/index.mjs'
import { CHART_WIDGETS_PLUGIN } from '../plugins/chart-widgets/index.mjs'
import { COMPOSITE_WIDGETS_PLUGIN } from '../plugins/composite-widgets/index.mjs'
import { CONTROL_WIDGETS_PLUGIN } from '../plugins/control-widgets/index.mjs'
import { FORM_WIDGETS_PLUGIN } from '../plugins/form-widgets'
import { GAUGE_WIDGETS_PLUGIN } from '../plugins/gauge-widgets/index.mjs'
import { INDICATOR_WIDGETS_PLUGIN } from '../plugins/indicator-widgets/index.mjs'
import { INPUT_WIDGETS_PLUGIN } from '../plugins/input-widgets/index.mjs'
import { NAV_WIDGETS_PLUGIN } from '../plugins/nav-widgets/index.mjs'
import { PAGE_WIDGETS_PLUGIN } from '../plugins/page-widgets'
import { POPUP_WIDGETS_PLUGIN } from '../plugins/popup-widgets/index.mjs'
import { PROCESS_INSTRUMENTS_PLUGIN } from '../plugins/process-instruments'
import { SWITCH_WIDGETS_PLUGIN } from '../plugins/switch-widgets/index.mjs'

// 自定义 SCADA 图元插件的生产装配清单；新增插件后在此导入并加入数组。
export const SCADA_SYMBOL_PLUGINS: CanvasPlugin[] = [
    PROCESS_INSTRUMENTS_PLUGIN,
    PAGE_WIDGETS_PLUGIN,
    ALARM_DASHBOARD_PLUGIN,
    FORM_WIDGETS_PLUGIN,
    COMPOSITE_WIDGETS_PLUGIN,
    CONTROL_WIDGETS_PLUGIN,
    INPUT_WIDGETS_PLUGIN,
    NAV_WIDGETS_PLUGIN,
    BUTTON_WIDGETS_PLUGIN,
    INDICATOR_WIDGETS_PLUGIN,
    SWITCH_WIDGETS_PLUGIN,
    GAUGE_WIDGETS_PLUGIN,
    CHART_WIDGETS_PLUGIN,
    POPUP_WIDGETS_PLUGIN,
    ALARM_WIDGETS_PLUGIN
]
